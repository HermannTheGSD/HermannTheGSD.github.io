'use strict';

// Samankokoiset kuvat voi korvata suoraan. Säilytä spritejen ruutujako.
const peliAsetukset = {
 // Tiedosto, suhteellinen voimakkuus, ohitettava alkuhiljaisuus (s), samanaikaiset toistot
 aanet: {
   hero: ['freesound_gamestudio-hero-skill-attack-reveal-5-388898.mp3', 0.88, 0, 3],
   gem: ['freesound_gamestudio-gem-release-384932.mp3', 0.85, 0, 3],
   juoma: ['freesound_community-pouring-a-beer-into-a-glass-71214.mp3', 1, 0, 1],
   rocket: ['freesound_community-rocketmp3-94928.mp3', 0.53, 0.10, 1],
   whip: ['freesound_community-whip-crack-swish-101456.mp3', 1, 0, 6],
   explosion: ['freesound_community-small-explosion-103779.mp3', 0.72, 0.04, 6],
   crash: ['u_mgq59j5ayf-sound-effect-car-crash-394903.mp3', 0.88, 0.045, 2]
 },
 kuvat: {
   taivas:'tausta1.webp', kaupunki:'tausta1_kaukainen.webp',
   lento:'lento_normaali.png', // 4 × 2, ruutu 256 × 144
   ammunta:'lento_ammunta.png', // 3 × 1, ruutu 256 × 144
   laser:'laser1.png', // 4 × 1, ruutu 104 × 64
   terveys:'health_item1.png', partikkelit:'Particle1.png',
   elamat:'elkut.png', vihollinen:'vihu1.png', hattu:'vihu_ammus1.png',
   vihollinen2:'vihu2.png', ammus2:'vihu_ammus2.png',
   savu:'savu.svg', auto:'auto1.png', autoValikko:'Itgetz_normaali.png'
 },
 vihollisRuutuja:5, hattuRuutuja:4, ammus2Ruutuja:8, // yksi vaakarivi
 // Uusi tölkki 25–45 pelisekunnin välein. Osuus täydestä energiasta.
 tolkki:{valiMin:25, valiMax:45, nopeus:355, osuus:0.25},
 varaelamat:3, energia:100, hattuVahinko:20, tormaysVahinko:35,
 paluuSuoja:3, osumaSuoja:0.85, // sekuntia
 tasoPisteet:5000, yhteenvetoSekunnit:6, vihollisPisteet:10,
 vihu2Osuus:[0.15,0.25], // todennäköisyys vihollista kohti tasoilla 1 ja 2
 ennakkoHeitto:0.35, // todennäköisyys vihollista kohti
 silmukka:0.18, // enintään yksi ehdokas ryhmää kohti
 autoRaja:1000000,
 // Nopeuskerroin, lisälaukausten määrä ja väli, lisäsilmukan mahdollisuus per vihollinen.
 vaikeudet:[
   {nimi:'Helppo',nopeus:1,lisa:0,vali:0,paluu:0},
   {nimi:'Normaali',nopeus:1.12,lisa:1,vali:1.05,paluu:.06},
   {nimi:'Vaikea',nopeus:1.25,lisa:2,vali:.72,paluu:.14},
   {nimi:'Diskokeisari',nopeus:1.4,lisa:3,vali:.48,paluu:.26}
 ],
 ryhmaMin:3, ryhmaMax:6, ryhmaValiMin:2.6, ryhmaValiMax:3.8,
 laserNopeus:2838, // pelaajan ammuksen nopeus pikseleinä sekunnissa
 vihollisNopeusMin:510, vihollisNopeusMax:720, hattuNopeus:930
};
