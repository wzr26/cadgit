/**
 * Sinh vector đối chiếu ngẫu nhiên C# ↔ TypeScript (P2-01c, tiêu chí T2).
 *
 * - Seed cố định (mulberry32): chạy lại ra đúng file cũ (kiểm tra ở tiêu chí).
 * - `entities-fuzz.json`: ≥ 400 ca `{name, in, body, hash}` do core-ts tính,
 *   phủ đủ 10 kiểu, ellipse đầy đủ theo tham số, căn lề, normal khác mặc định,
 *   số ở biên làm tròn, emoji, tên Việt tổ hợp lẫn phân rã.
 * - `rejects-fuzz.json`: ≥ 100 ca `{name, in, error}` bị core-ts từ chối kèm mã.
 *
 * Chạy: `npm run vectors:fuzz` (build rồi chạy script này).
 * KHÔNG sửa file vector đã đóng băng; chỉ thêm 2 file mới.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { blobToEntity, entityToBlob } from '../dist/index.js';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(dirname(scriptDir));
const outDir = join(repoRoot, 'spec', 'vectors', 'canonical');

const SEED = 20261026;

function mulberry32(seed) {
  let state = seed >>> 0;
  return function () {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(SEED);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const rint = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const rdouble = (min, max) => min + rand() * (max - min);

const PROPS_CHOICES = [
  { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  { color: 'byblock', linetype: 'byblock', lineweight: 'byblock' },
  { color: 'aci:1', linetype: 'continuous', lineweight: 'default' },
  { color: 'aci:255', linetype: 'dashed', lineweight: 'lw:0' },
  { color: 'aci:200', linetype: 'Continuous', lineweight: 'lw:211' },
  { color: 'rgb:255,128,0', linetype: 'DASHED', lineweight: 'lw:25' },
  { color: 'rgb:0,0,0', linetype: 'MyStyle', lineweight: 'lw:100' },
];

const STYLES = ['standard', 'Standard', 'STANDARD', 'dashed', 'MyStyle', 'Kiểu 1', 'Kiểu 2'];
const CONTENTS = [
  'x',
  '',
  'Hello',
  '😀',
  'Nhà A 🏠',
  'Nhà A',
  'Thăm dò',
  'Thăm dò',
  'Dòng 1\\PDòng 2',
  '{\\fArial|b0|i0;Chữ đậm}',
  'a/b c:d;e,f=g',
];

function pt3(scale = 10000) {
  return [rdouble(-scale, scale), rdouble(-scale, scale), rdouble(-scale, scale)];
}

function boundaryQ6() {
  // Số ở biên làm tròn: ...xxx,5 ở chữ số thứ 7.
  const n = rint(-2000000, 2000000);
  return (n + (rand() < 0.5 ? 0.5 : -0.5)) / 1000000;
}

function boundaryQ9() {
  const n = rint(-2000000000, 2000000000);
  return (n + (rand() < 0.5 ? 0.5 : -0.5)) / 1000000000;
}

function normal() {
  const r = rand();
  if (r < 0.4) return undefined; // mặc định [0,0,1]: bị bỏ
  if (r < 0.6) return [0, 0, 1];
  return [rdouble(-1, 1), rdouble(-1, 1), rdouble(-1, 1)];
}

function withNormal(geom) {
  const n = normal();
  if (n !== undefined) geom.normal = n;
  return geom;
}

function fuzzEntity(type, i) {
  const props = pick(PROPS_CHOICES);
  switch (type) {
    case 'Line':
      return {
        type: 'Line',
        geom: { start: pt3(), end: Math.random() < 0 ? pt3() : [boundaryQ6(), boundaryQ6(), boundaryQ6()] },
        props,
      };
    case 'Point':
      return { type: 'Point', geom: { position: pt3() }, props };
    case 'Circle':
      return {
        type: 'Circle',
        geom: withNormal({ center: pt3(), radius: Math.abs(rdouble(0.000001, 10000)) + (rand() < 0.2 ? 0.5e-6 : 0) }),
        props,
      };
    case 'Arc':
      return {
        type: 'Arc',
        geom: withNormal({
          center: pt3(),
          radius: Math.abs(rdouble(0.000001, 5000)),
          startAngle: rdouble(-4 * Math.PI, 4 * Math.PI),
          endAngle: rdouble(-4 * Math.PI, 4 * Math.PI),
        }),
        props,
      };
    case 'Ellipse': {
      const mode = rand();
      const base = {
        center: pt3(),
        majorAxis: [rdouble(0.001, 100), rdouble(-100, 100), rdouble(-100, 100)],
        radiusRatio: rand() < 0.2 ? boundaryQ9() : rdouble(0.000001, 1),
      };
      if (mode < 0.25) return { type: 'Ellipse', geom: withNormal({ ...base, closed: true }), props };
      if (mode < 0.4) {
        // Ellipse đầy đủ theo tham số (spec §6): phải thành closed:true.
        const s = rdouble(-2 * Math.PI, 2 * Math.PI);
        return { type: 'Ellipse', geom: withNormal({ ...base, startParam: s, endParam: s + 2 * Math.PI }), props };
      }
      return {
        type: 'Ellipse',
        geom: withNormal({ ...base, startParam: rdouble(-4 * Math.PI, 4 * Math.PI), endParam: rdouble(-4 * Math.PI, 4 * Math.PI) }),
        props,
      };
    }
    case 'LWPolyline': {
      const n = rint(1, 5);
      const vertices = [];
      for (let k = 0; k < n; k += 1) {
        vertices.push([rdouble(-500, 500), rdouble(-500, 500), rand() < 0.3 ? boundaryQ9() : rdouble(-2, 2), rand() < 0.3 ? boundaryQ6() : rdouble(0, 5), rdouble(0, 5)]);
      }
      const geom = { vertices };
      if (rand() < 0.4) geom.closed = true;
      if (rand() < 0.3) geom.elevation = rand() < 0.5 ? 0 : rdouble(-100, 100);
      return { type: 'LWPolyline', geom: withNormal(geom), props };
    }
    case 'Polyline2d': {
      const n = rint(1, 5);
      const vertices = [];
      for (let k = 0; k < n; k += 1) vertices.push([rdouble(-500, 500), rdouble(-500, 500), rdouble(-1, 1)]);
      const geom = { vertices };
      if (rand() < 0.4) geom.closed = true;
      if (rand() < 0.3) geom.elevation = rdouble(-100, 100);
      return { type: 'Polyline2d', geom: withNormal(geom), props };
    }
    case 'Polyline3d': {
      const n = rint(1, 5);
      const vertices = [];
      for (let k = 0; k < n; k += 1) vertices.push(pt3(500));
      const geom = { vertices };
      if (rand() < 0.4) geom.closed = true;
      return { type: 'Polyline3d', geom, props };
    }
    case 'Text': {
      const geom = {
        position: pt3(),
        height: Math.abs(rdouble(0.001, 100)),
        rotation: rdouble(-4 * Math.PI, 4 * Math.PI),
        contents: pick(CONTENTS),
        style: pick(STYLES),
      };
      if (rand() < 0.3) geom.widthFactor = rand() < 0.5 ? 0.8 : 1.5;
      if (rand() < 0.2) geom.oblique = rdouble(-1, 1);
      const align = rand();
      if (align < 0.3) {
        geom.hAlign = rint(1, 3);
        geom.alignPoint = pt3();
      } else if (align < 0.5) {
        geom.vAlign = rint(1, 3);
        geom.alignPoint = pt3();
      }
      if (rand() < 0.15) geom.mirrorX = true;
      if (rand() < 0.15) geom.mirrorY = true;
      return { type: 'Text', geom: withNormal(geom), props };
    }
    case 'MText': {
      const geom = {
        location: pt3(),
        height: Math.abs(rdouble(0.001, 100)),
        rotation: rdouble(-4 * Math.PI, 4 * Math.PI),
        contents: pick(CONTENTS),
        style: pick(STYLES),
      };
      if (rand() < 0.4) geom.width = Math.abs(rdouble(1, 500));
      if (rand() < 0.4) geom.attachment = rint(2, 9);
      return { type: 'MText', geom: withNormal(geom), props };
    }
    default:
      throw new Error('kieu la: ' + type);
  }
}

const TYPES = ['Line', 'Point', 'Circle', 'Arc', 'Ellipse', 'LWPolyline', 'Polyline2d', 'Polyline3d', 'Text', 'MText'];

const entities = [];
const perType = 40;
let serial = 0;
for (const type of TYPES) {
  let made = 0;
  let attempts = 0;
  while (made < perType) {
    attempts += 1;
    if (attempts > perType * 50) throw new Error('không sinh đủ ca hợp lệ cho ' + type);
    const input = fuzzEntity(type, serial);
    try {
      const { body, hash } = entityToBlob(input);
      // Vòng blob → entity → blob giữ nguyên (kiểm tra ngay tại lúc sinh).
      const again = entityToBlob(blobToEntity(body));
      if (again.body !== body || again.hash !== hash) {
        throw new Error(`vong kin lech o ca tam ${type}: ${body} vs ${again.body}`);
      }
      entities.push({ name: `fuzz-${type.toLowerCase()}-${String(made).padStart(3, '0')}`, in: input, body, hash });
      made += 1;
      serial += 1;
    } catch (error) {
      if (error && error.code && error.code.startsWith('bad_')) {
        // Input ngau nhien khong hop le: bo qua, sinh cai khac.
        continue;
      }
      throw error;
    }
  }
}

// ---------------------------------------------------------------- rejects
const rejects = [];
function addReject(name, kind, input) {
  let thrown;
  try {
    if (kind === 'entity') entityToBlob(input);
    else blobToEntity(input);
  } catch (error) {
    thrown = error;
  }
  if (thrown === undefined) throw new Error(`ca "${name}" phai bi tu choi nhung lai duoc chap nhan`);
  if (!thrown.code) throw new Error(`ca "${name}" nem loi khong co ma: ${thrown}`);
  rejects.push({ name, in: input, error: thrown.code });
}

let ri = 0;
const rname = (cat) => `fuzz-reject-${cat}-${String(ri++).padStart(3, '0')}`;

// null lồng nhau (15)
for (let k = 0; k < 5; k += 1) addReject(rname('null'), 'entity', { type: 'Line', geom: { start: [null, 0, 0], end: [1, 0, 0] }, props: PROPS_CHOICES[0] });
for (let k = 0; k < 5; k += 1) addReject(rname('null'), 'entity', { type: 'Circle', geom: { center: [0, 0, 0], radius: null }, props: PROPS_CHOICES[0] });
for (let k = 0; k < 3; k += 1) addReject(rname('null'), 'body', '{"a":null}');
for (let k = 0; k < 2; k += 1) addReject(rname('null'), 'body', '{"geom":null,"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Point","v":1}');

// số ngoài ±(2^53-1), cả trong lẫn ngoài miền long (15)
addReject(rname('range'), 'entity', { type: 'Line', geom: { start: [9007199254740993, 0, 0], end: [0, 0, 0] }, props: PROPS_CHOICES[0] });
addReject(rname('range'), 'entity', { type: 'Line', geom: { start: [-9007199254740993, 0, 0], end: [0, 0, 0] }, props: PROPS_CHOICES[0] });
addReject(rname('range'), 'entity', { type: 'Point', geom: { position: [12345678901234567890, 0, 0] }, props: PROPS_CHOICES[0] });
addReject(rname('range'), 'entity', { type: 'Circle', geom: { center: [0, 0, 0], radius: 1e30 }, props: PROPS_CHOICES[0] });
addReject(rname('range'), 'entity', { type: 'Circle', geom: { center: [0, 0, 0], radius: -1e30 }, props: PROPS_CHOICES[0] });
for (let k = 0; k < 5; k += 1) addReject(rname('range'), 'entity', { type: 'Line', geom: { start: [rdouble(1e10, 1e15) * (k % 2 === 0 ? 1 : -1), 0, 0], end: [0, 0, 0] }, props: PROPS_CHOICES[0] });
for (let k = 0; k < 5; k += 1) addReject(rname('range'), 'body', `{"a":${k % 2 === 0 ? '9007199254740993' : '123456789012345678901234567890'}}`);

// surrogate lẻ (10)
// surrogate lẻ: chỉ dạng chuỗi body (đường text thô) để cả hai phía đều quan sát
// được ký tự lẻ. Dạng entity (wt object) qua Newtonsoft bị sanitize ngay khi đọc
// (thành U+FFFD) nên không đưa vào vector; đường ToBlob với surrogate thật được
// kiểm riêng trong C# (ErrorCaseTests.C_LoneSurrogateInEntityRejected).
for (const s of ['\ud800', '\udc00', 'a\ud800b', 'x\udc00y', '\ud800\ud800', 'ab\udc00']) {
  addReject(rname('surrogate'), 'body', JSON.stringify({ a: s }));
}
for (const s of ['\ud800x', 'y\udc00', '\ud800\ud800']) {
  addReject(rname('surrogate'), 'body', JSON.stringify({ text: s }));
}
addReject(rname('surrogate'), 'body', '{"nested":{"deep":"\\ud800"}}');

// thiếu trường (20)
addReject(rname('missing'), 'entity', { geom: { start: [0, 0, 0], end: [1, 1, 1] }, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Line', props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Line', geom: { start: [0, 0, 0], end: [1, 1, 1] } });
addReject(rname('missing'), 'entity', { type: 'Line', geom: { start: [0, 0] }, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Circle', geom: { center: [0, 0, 0] }, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Point', geom: {}, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Text', geom: { position: [0, 0, 0], height: 1, rotation: 0, style: 'standard' }, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'MText', geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x' }, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Arc', geom: { center: [0, 0, 0], radius: 1, startAngle: 0 }, props: PROPS_CHOICES[0] });
addReject(rname('missing'), 'entity', { type: 'Ellipse', geom: { center: [0, 0, 0], majorAxis: [1, 0, 0] }, props: PROPS_CHOICES[0] });
for (const badV of [0, 2, 3, 4, 9]) addReject(rname('missing'), 'body', `{"geom":{"position":[0,0,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Point","v":${badV}}`);
addReject(rname('missing'), 'body', '{"geom":{"position":[0,0,0]},"props":{"color":"bylayer","linetype":"bylayer"},"type":"Point","v":1}');
addReject(rname('missing'), 'body', '{"geom":{"position":[0,0,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"v":1}');
addReject(rname('missing'), 'body', '{"geom":{"position":[0,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Point","v":1}');
addReject(rname('missing'), 'body', '{"geom":{},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Point","v":1}');

// giá trị ngoài miền (25)
for (const r of [0, -1, -0.5]) addReject(rname('domain'), 'entity', { type: 'Circle', geom: { center: [0, 0, 0], radius: r }, props: PROPS_CHOICES[0] });
for (const r of [0, -0.5, 1.000000001, 2]) addReject(rname('domain'), 'entity', { type: 'Ellipse', geom: { center: [0, 0, 0], majorAxis: [1, 0, 0], radiusRatio: r, closed: true }, props: PROPS_CHOICES[0] });
for (const a of [0, 10, -1]) addReject(rname('domain'), 'entity', { type: 'MText', geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 's', attachment: a }, props: PROPS_CHOICES[0] });
for (const c of ['purple', 'aci:0', 'aci:256', 'rgb:256,0,0', 'rgb:1,2', 'RED']) addReject(rname('domain'), 'entity', { type: 'Point', geom: { position: [0, 0, 0] }, props: { color: c, linetype: 'bylayer', lineweight: 'bylayer' } });
for (const l of ['lw:212', 'lw:-1', '10mm']) addReject(rname('domain'), 'entity', { type: 'Point', geom: { position: [0, 0, 0] }, props: { color: 'bylayer', linetype: 'bylayer', lineweight: l } });
addReject(rname('domain'), 'entity', { type: 'Hatch', geom: {}, props: PROPS_CHOICES[0] });
addReject(rname('domain'), 'entity', { type: 'Point', geom: { position: [0, 0] }, props: PROPS_CHOICES[0] });
addReject(rname('domain'), 'entity', { type: 'Text', geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'a\u0007b' }, props: PROPS_CHOICES[0] });
addReject(rname('domain'), 'entity', { type: 'Text', geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', hAlign: 1 }, props: PROPS_CHOICES[0] });
addReject(rname('domain'), 'body', '{"geom":{"center":[0,0,0],"normal":[0,0,1000000000],"radius":1000000},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Circle","v":1}');
addReject(rname('domain'), 'body', '{"geom":{"elevation":0,"vertices":[[0,0,0]]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Polyline2d","v":1}');
addReject(rname('domain'), 'body', '{"geom":{"closed":false,"vertices":[[0,0,0,0,0]]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"LWPolyline","v":1}');
addReject(rname('domain'), 'body', '{"geom":{"color":"bylayer"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Point","v":1}');

// thân không chuẩn hóa (15)
for (const s of ['{khong phai JSON', '{"a": 1}', '{"a":-0}', '{"a":1.5}', '{"a":null}', '{"a":1,"a":2}', '{"a":"\\/"}', '  {"a":1}', '{"a":1} ', '', 'null', '[1,2]', '"str"']) {
  addReject(rname('noncanonical'), 'body', s);
}
addReject(rname('noncanonical'), 'body', '{"a":"\\ud800"}');

// ---------------------------------------------------------------- ghi file
mkdirSync(outDir, { recursive: true });
for (const [file, data] of [['entities-fuzz.json', entities], ['rejects-fuzz.json', rejects]]) {
  const text = `${JSON.stringify(data, null, 2)}\n`;
  writeFileSync(join(outDir, file), text, { encoding: 'utf8' });
  console.log(`${file}: ${data.length} ca`);
}
console.log(`seed: ${SEED}`);
console.log(`da ghi vao ${outDir}`);
