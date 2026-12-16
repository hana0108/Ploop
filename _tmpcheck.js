const fs=require('fs');
const p='src/app/pages/location-sensors/location-sensors.page.html';
const b=fs.readFileSync(p);
console.log(b.slice(0,4));
console.log(b.slice(0,120).toString('utf8'));
