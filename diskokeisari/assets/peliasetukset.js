'use strict';
// Tiedostonimet ovat suhteessa assets-kansioon. Kirjainkoolla on merkitystä.
// Samankokoiset kuvat voi korvata suoraan. Säilytä spritejen ruutujako.
const peliAsetukset = {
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
 vihollisNopeusMin:245, vihollisNopeusMax:370, hattuNopeus:450
};
