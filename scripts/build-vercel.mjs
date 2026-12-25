import {cpSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

// Publish only public assets. HTML depends on the session and module permissions.
mkdirSync('dist/web/assets', {recursive:true});
cpSync('redirect/robots.txt','dist/web/robots.txt');
cpSync('vendor/pdfjs','dist/web/assets/pdfjs-5.6.205',{recursive:true});
execFileSync(process.execPath,['--test','scripts/gateway.test.mjs','scripts/pc-gateway-guard.test.mjs','scripts/pc-backend.test.mjs'],{stdio:'inherit'});
