import { createRequire as __seamCreateRequire } from 'node:module';
import { fileURLToPath as __seamFileURLToPath } from 'node:url';
import { dirname as __seamDirname } from 'node:path';
const require = __seamCreateRequire(import.meta.url);
const __filename = __seamFileURLToPath(import.meta.url);
const __dirname = __seamDirname(__filename);
import{isAbsolute as a,relative as l,resolve as p}from"node:path";var w=new Set([".git","node_modules",".seam",".claude"]);function f(i,d,e){let t=e.replace(/\\/g,"/"),o=t.split("/");if(t===""||t.startsWith("/")||a(e)||t.includes("\0")||o.includes("..")||o.includes("."))throw new Error(`${e} is not a path inside the app.`);let s=l(i,p(i,d)).replace(/\\/g,"/");if(s.startsWith("..")||a(s))throw new Error("the app folder is outside the project.");let n=s===""||s==="."?"":s,c=n===""||t===n||t.startsWith(`${n}/`)?t:`${n}/${t}`,r=l(i,p(i,c)).replace(/\\/g,"/");if(r!==c||r.startsWith("..")||r==="")throw new Error(`${e} leaves the project, so it cannot be written.`);let h=r.split("/")[0]??"";if(w.has(h))throw new Error(`${e} is in a protected place, so it cannot be written.`);return r}export{f as a};
