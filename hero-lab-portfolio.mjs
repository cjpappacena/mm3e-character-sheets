const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_FILE = 64 * 1024 * 1024;
const MAX_XML = 16 * 1024 * 1024;
const STATBLOCK = /^statblocks_xml\/[^/\\]+\.xml$/i;

function centralDirectory(view) {
  for (let offset = view.byteLength-22; offset >= Math.max(0,view.byteLength-65557); offset--) {
    if (view.getUint32(offset,true) !== END || offset+22+view.getUint16(offset+20,true) !== view.byteLength) continue;
    const count = view.getUint16(offset+10,true);
    const length = view.getUint32(offset+12,true);
    const start = view.getUint32(offset+16,true);
    if (view.getUint32(offset+4,true) || count !== view.getUint16(offset+8,true) ||
        count === 0xffff || start+length > offset) break;
    return {count,start,end:start+length};
  }
  throw new Error("This .por does not contain a supported ZIP directory.");
}

function statblockEntries(bytes,view) {
  const {count,start,end} = centralDirectory(view);
  const entries = [];
  let offset = start;
  for (let index = 0; index < count; index++) {
    if (offset+46 > end || view.getUint32(offset,true) !== CENTRAL) throw new Error("The .por directory is damaged.");
    const nameLength = view.getUint16(offset+28,true);
    const afterName = offset+46+nameLength;
    const next = afterName+view.getUint16(offset+30,true)+view.getUint16(offset+32,true);
    if (next > end) throw new Error("The .por directory is damaged.");
    const name = new TextDecoder().decode(bytes.subarray(offset+46,afterName));
    if (STATBLOCK.test(name)) {
      entries.push({name,flags:view.getUint16(offset+8,true),method:view.getUint16(offset+10,true),
        checksum:view.getUint32(offset+16,true),compressed:view.getUint32(offset+20,true),
        size:view.getUint32(offset+24,true),start:view.getUint32(offset+42,true),directory:start});
    }
    offset = next;
  }
  if (!entries.length) throw new Error("This .por does not include XML statblocks. Export XML from Hero Lab for this portfolio.");
  if (entries.reduce((total,entry) => total+entry.size,0) > MAX_XML) throw new Error("The .por contains too much XML.");
  return entries;
}

const CRC_TABLE = Uint32Array.from({length:256},(_,index) => {
  for (let step = 0; step < 8; step++) index = (index >>> 1) ^ (index & 1 ? 0xedb88320 : 0);
  return index;
});

async function extractXml(bytes,view,entry) {
  const {start,directory,compressed,size,method,flags,checksum} = entry;
  if (flags & 1 || ![0,8].includes(method) || start+30 > directory || view.getUint32(start,true) !== LOCAL) {
    throw new Error(entry.name+" uses an unsupported ZIP entry.");
  }
  const begin = start+30+view.getUint16(start+26,true)+view.getUint16(start+28,true);
  if (begin+compressed > directory || view.getUint16(start+8,true) !== method) throw new Error(entry.name+" is damaged.");
  let data = bytes.subarray(begin,begin+compressed);
  if (method === 8) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    data = new Uint8Array(size);
    let filled = 0;
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      if (filled+value.length > size) {
        await reader.cancel();
        throw new Error(entry.name+" does not match its declared size.");
      }
      data.set(value,filled);
      filled += value.length;
    }
    if (filled !== size) throw new Error(entry.name+" is incomplete.");
  }
  let crc = 0xffffffff;
  for (const value of data) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ value) & 255];
  if (data.length !== size || ((crc ^ 0xffffffff) >>> 0) !== checksum) throw new Error(entry.name+" failed the ZIP integrity check.");
  return new TextDecoder("utf-8",{fatal:true}).decode(data);
}

export async function readHeroLabFile(file) {
  if (file.size > MAX_FILE) throw new Error("Choose a Hero Lab file smaller than 64 MB.");
  if (!/\.por$/i.test(file.name)) return [{name:file.name,xml:await file.text()}];
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const result = [];
  for (const entry of statblockEntries(bytes,view)) result.push({name:entry.name,xml:await extractXml(bytes,view,entry)});
  return result;
}
