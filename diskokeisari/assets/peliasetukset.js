'use strict';
// Tiedostonimet ovat suhteessa assets-kansioon. Kirjainkoolla on merkitystä.
// Samankokoiset kuvat voi korvata suoraan. Säilytä spritejen ruutujako.
const peliAsetukset = {
 // Tiedosto, suhteellinen voimakkuus, ohitettava alkuhiljaisuus (s), samanaikaiset toistot
 aanet: {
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
   elamat:'elkut.png', vihollinen:'vihu1.png', hattu:'vihu_ammus1.png',
   savu:'savu.svg', auto:'auto1.png'
 },
 vihollisRuutuja:5, hattuRuutuja:4, // yksi vaakarivi
 varaelamat:3, energia:100, hattuVahinko:20, tormaysVahinko:35,
 paluuSuoja:3, osumaSuoja:0.85, // sekuntia
 ryhmaMin:3, ryhmaMax:6, ryhmaValiMin:4.7, ryhmaValiMax:7.2,
 vihollisNopeusMin:294, vihollisNopeusMax:444, hattuNopeus:450
};
