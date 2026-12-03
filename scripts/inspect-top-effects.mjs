import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const mod5L = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-5LYL4IQS.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);
  const key = modXL.a(resConfig.k, resConfig.g);

  const ids = [10038, 10030, 10032, 10036, 10068, 10087];
  for (const id of ids) {
    const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
    const url = 'https://cdn-mct.tepaylink.vn/h5/' + rel;
    let u8;
    const localPath = path.join('client/cdn-mct.tepaylink.vn/h5', rel);
    if (fs.existsSync(localPath)) {
      const buf = fs.readFileSync(localPath);
      u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else {
      const res = await fetch(url);
      if (!res.ok) {
        console.log(`Failed to fetch eid${id}`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(path.dirname(localPath), { recursive: true });
      fs.writeFileSync(localPath, buf);
      u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }

    const dec = modXL.d(key, u8);
    const parsed = await mod5L.d(dec);
    const s = parsed.statuses[0];
    console.log(`eid${id}:`, {
      name: s.name,
      frames: s.frames,
      time: s.time,
      width: s.width,
      height: s.height,
      partsCount: s.parts?.length,
      samplePart: s.parts?.find(Boolean)
    });
  }
}

main().catch(console.error);
