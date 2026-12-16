"""Glass lens renderer for FX Studio Online (RGB layer, bounded tiled processing)."""
import math
import colorsys
import numpy as np
import cv2
_SRGB = np.arange(256, dtype=np.float32) / 255
_LINEAR = np.where(_SRGB <= .04045, _SRGB / 12.92, ((_SRGB + .055) / 1.055) ** 2.4)

def _smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)

def _encode(linear):
    linear = np.clip(linear, 0, 1)
    return np.rint(255 * np.where(linear <= .0031308, linear * 12.92,
                                  1.055 * linear ** (1 / 2.4) - .055)).astype(np.uint8)

def apply_glass_lens(rgb, p, opacity, mode, blend):
    """Return RGB; geometry normalized to short side, original alpha handled by caller."""
    h, w = rgb.shape[:2]
    out = rgb.copy()
    if opacity <= 0:
        return out
    radius = max(.25, min(w, h) * p['Size (%)'] / 200)
    cx = (w - 1) * p['Position X (%)'] / 100
    cy = (h - 1) * p['Position Y (%)'] / 100
    refr = p['Refraction'] / 100
    tint = p['Tint strength'] / 100
    shade = p['Shading'] / 100
    reflect = p['Reflection strength'] / 100
    rough = p['Reflection softness'] / 100
    shadow = p['Cast shadow'] / 100
    angle = math.radians(p['Light direction (°)'])
    lx, ly = math.cos(angle), -math.sin(angle)
    tint_rgb = np.array(colorsys.hsv_to_rgb(p['Glass hue (°)'] / 360, 1, 1), dtype=np.float32)
    reach = radius * (1.55 if shadow else 1) + 2
    x0, x1 = max(0, math.floor(cx-reach)), min(w, math.ceil(cx+reach)+1)
    y0, y1 = max(0, math.floor(cy-reach)), min(h, math.ceil(cy+reach)+1)
    xx = (np.arange(x0, x1, dtype=np.float32)[None, :] - cx) / radius
    # Keep temporary arrays bounded even on the maximum 3 MP working image.
    for top in range(y0, y1, 96):
        bottom = min(y1, top+96)
        yy = (np.arange(top, bottom, dtype=np.float32)[:, None] - cy) / radius
        r2 = xx*xx + yy*yy
        r = np.sqrt(r2)
        edge = _smooth((1-r)*radius + .5)
        z = np.sqrt(np.maximum(0, 1-r2))
        along = xx*lx + yy*ly
        across = -xx*ly + yy*lx
        # Convex glass: inverse mapping magnifies the centre and bends at the rim.
        scale = 1 - refr * (.35 + .43*(1-z))
        map_x = np.ascontiguousarray(cx + radius*xx*scale, dtype=np.float32)
        map_y = np.ascontiguousarray(cy + radius*yy*scale, dtype=np.float32)
        base = rgb[top:bottom, x0:x1]
        if refr:
            sample = cv2.remap(rgb, map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        else:
            sample = base
        linear = _LINEAR[sample]
        thickness = .25 + .75*z
        linear *= 1 - (.83*tint*thickness[:,:,None]) * (1-tint_rgb)
        rim = np.exp(-((r-.94)/.055)**2)
        dark = .26*np.maximum(0,-along)*(.45+.55*r) + .42*rim*(.55-.35*along)
        linear *= np.clip(1-shade*dark, 0, 1)[:,:,None]
        if reflect:
            # Schlick-inspired Fresnel, broad area light, smaller secondary reflection.
            fresnel = .04+.96*(1-z)**5
            spread = .09+.29*rough
            key = np.exp(-((along-.57)/spread)**2 - (across/(.33+.36*rough))**2)
            small = np.exp(-((along+.65)/(.065+.13*rough))**2 - ((across-.17)/(.17+.22*rough))**2)
            rim_light = np.exp(-((r-.975)/(.018+.025*rough))**2) * np.clip(.52+.48*along,0,1)
            light = np.clip(reflect*(.19*fresnel+.64*key+.15*small+.59*rim_light),0,.92)
            linear = linear*(1-light[:,:,None])+light[:,:,None]*np.array([.94,.97,1],np.float32)
        glass = _encode(linear)
        # Offset contact shadow outside the glass, smoothly truncated to a finite ROI.
        if shadow:
            sr = np.sqrt((xx+.10*lx)**2 + (yy+.10*ly)**2)
            fall = np.exp(-(np.maximum(0,sr-.98)/.14)**2) * (1-_smooth((sr-1.28)/.13))
            shadow_weight = shadow*.58*fall*(1-edge)
        else:
            shadow_weight = np.zeros_like(edge)
        # Blend only where glass or its shadow exists. Outside stays bit-identical.
        blended = blend(base, glass, 1.0, mode).astype(np.float32)
        result = base.astype(np.float32) + opacity * (edge[:,:,None]*(blended-base) - shadow_weight[:,:,None]*base)
        out[top:bottom,x0:x1] = np.rint(np.clip(result,0,255)).astype(np.uint8)
    return out
