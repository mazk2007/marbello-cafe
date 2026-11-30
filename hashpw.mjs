// usage: node hashpw.mjs role passwordfile -> prints SQL
import fs from 'fs';import crypto from 'crypto';
const [role,file]=process.argv.slice(2);const pass=fs.readFileSync(file,'utf8').replace(/\r?\n$/,'');
const salt=crypto.randomBytes(16);const hash=crypto.pbkdf2Sync(pass,salt,100000,32,'sha256');
const u=b=>b.toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const v=JSON.stringify({salt:u(salt),hash:u(hash)});
console.log(`INSERT INTO kv(k,v) VALUES('user:${role}','${v}') ON CONFLICT(k) DO UPDATE SET v=excluded.v;`);
