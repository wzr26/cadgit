/**
 * Sinh bộ vector `spec/vectors/canonical/` — hợp đồng giữa TypeScript và C#.
 *
 * Chạy: `npm run vectors` (build rồi chạy script này).
 *
 * Script tự kiểm tra: 5 blob chuẩn ở `spec/format.md` §9.2 phải cho ra đúng thân
 * và đúng mã băm đã gõ cứng, và mọi ca trong `rejects.json` phải đúng là bị từ
 * chối với mã lỗi ghi kèm. Lệch thì script báo lỗi và không ghi file.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  angle,
  blobToEntity,
  entityToBlob,
  q6,
  q9,
  roundHalfEven,
  writeJsonString,
} from '../dist/index.js';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(dirname(scriptDir));
const outDir = join(repoRoot, 'spec', 'vectors', 'canonical');

const PROPS = { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' };

/** Thuoc tinh co mau rieng. */
const PROPS_ACI3 = { color: 'aci:3', linetype: 'continuous', lineweight: 'default' };

// ---------------------------------------------------------------- numbers
const NUMBER_CASES = [
  ['roundHalfEven', 0.5],
  ['roundHalfEven', 1.5],
  ['roundHalfEven', 2.5],
  ['roundHalfEven', -0.5],
  ['roundHalfEven', -1.5],
  ['roundHalfEven', -2.5],
  ['roundHalfEven', 0.4999999999999999],
  ['roundHalfEven', 2.5000000000000004],
  ['roundHalfEven', 0],
  ['roundHalfEven', -0],
  ['roundHalfEven', 3.5],
  ['roundHalfEven', 4.5],
  ['roundHalfEven', -3.5],
  ['roundHalfEven', 0.25],
  ['roundHalfEven', 0.75],
  ['roundHalfEven', -0.25],
  ['q6', 1],
  ['q6', 10.5],
  ['q6', -3.25],
  ['q6', 0.1234565],
  ['q6', 2700.0000004],
  ['q6', 0],
  ['q6', -0],
  ['q6', 0.0000005],
  ['q6', 0.0000015],
  ['q6', 1e-7],
  ['q6', 123.456789],
  ['q6', -0.0000005],
  ['q6', -0.1234565],
  ['q9', 1],
  ['q9', 0.5],
  ['q9', -0.175],
  ['q9', 0.414213562],
  ['q9', 3.14159265358979],
  ['q9', 0],
  ['q9', -0],
  ['q9', 1e-10],
  ['q9', 0.0000000005],
  ['q9', 0.0000000015],
  ['q9', -1.5707963267948966],
  ['angle', 0],
  ['angle', Math.PI / 2],
  ['angle', -Math.PI / 2],
  ['angle', 2 * Math.PI],
  ['angle', 7],
  ['angle', -1e-20],
  ['angle', 3 * Math.PI * 0.5],
  ['angle', -2 * Math.PI],
  ['angle', 2 * Math.PI - 1e-9],
  ['angle', 1e-20],
  ['angle', 4 * Math.PI],
  ['angle', -7],
];

const FUNCTIONS = { roundHalfEven, q6, q9, angle };

const numbers = NUMBER_CASES.map(([fn, input]) => {
  const out = FUNCTIONS[fn](input);
  if (!Number.isInteger(out)) {
    throw new Error(`${fn}(${input}) khong ra so nguyen: ${out}`);
  }
  return { fn, in: input, out };
});

// ---------------------------------------------------------------- strings
// `out` la chuoi JSON da ghi, KEM dau nhay ngoai.
const STRING_CASES = [
  '',
  'abc',
  'a"b',
  'a\\b',
  'a\nb',
  'a\tb',
  'a\rb',
  'a\fb',
  'a\bb',
  'a\u0000b',
  'a\u001fb',
  'a\u001Fb',
  'a/b',
  'a\u007fb',
  'a\u2028b',
  'a\u2029b',
  'a\u00e9b',
  'a\u0080b',
  'a\u00dfb',
  'Nh\u00e0 A',
  'Nha\u0300 A',
  '"',
  '\\\\',
  'a\tb\tc',
];

const strings = STRING_CASES.map((input) => ({ in: input, out: writeJsonString(input) }));

// ---------------------------------------------------------------- entities
const ENTITIES = [
  // --- 5 blob chuan, spec/format.md §9.2 ---
  ['E1-line', { type: 'Line', geom: { start: [1, 2, 0], end: [5, 2, 0] }, props: PROPS }],
  [
    'E2-circle',
    {
      type: 'Circle',
      geom: { center: [10.5, -3.25, 0], radius: 2.5 },
      props: { color: 'aci:3', linetype: 'continuous', lineweight: 'lw:25' },
    },
  ],
  [
    'E3-arc',
    {
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: Math.PI / 2 },
      props: PROPS,
    },
  ],
  [
    'E4-lwpolyline',
    {
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, 0, 0, 0],
          [10, 0, 0.414213562, 0, 0],
          [10, 10, 0, 0, 0],
        ],
        closed: true,
      },
      props: { color: 'rgb:255,128,0', linetype: 'bylayer', lineweight: 'bylayer' },
    },
  ],
  [
    'E5-text',
    {
      type: 'Text',
      geom: { position: [100, 200, 0], height: 2.5, rotation: 0, contents: 'Nh\u00e0 A', style: 'Standard' },
      props: PROPS,
    },
  ],

  // --- Line ---
  [
    'line-negative-coordinates',
    { type: 'Line', geom: { start: [-1.5, -2.25, 0], end: [-5.125, 0, 0] }, props: PROPS },
  ],
  [
    'line-with-acci-color',
    {
      type: 'Line',
      geom: { start: [0, 0, 0], end: [1, 0, 0] },
      props: { color: 'aci:1', linetype: 'dashed', lineweight: 'lw:50' },
    },
  ],
  [
    'line-vertical',
    { type: 'Line', geom: { start: [0, 0, 0], end: [0, 0, 12.5] }, props: PROPS },
  ],

  // --- Point ---
  ['point-at-origin', { type: 'Point', geom: { position: [0, 0, 0] }, props: PROPS }],
  [
    'point-negative',
    { type: 'Point', geom: { position: [-1.5, -2.25, -0.5] }, props: PROPS },
  ],

  // --- Circle ---
  [
    'circle-default-normal-omitted',
    { type: 'Circle', geom: { center: [0, 0, 0], radius: 1, normal: [0, 0, 1] }, props: PROPS },
  ],
  [
    'circle-tilted-normal',
    { type: 'Circle', geom: { center: [0, 0, 0], radius: 1, normal: [0, 0, 0.5] }, props: PROPS },
  ],
  [
    'circle-large-radius',
    { type: 'Circle', geom: { center: [0, 0, 0], radius: 123456.789 }, props: PROPS },
  ],

  // --- Arc ---
  [
    'arc-negative-start-angle',
    {
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: -Math.PI / 2, endAngle: 0 },
      props: PROPS,
    },
  ],
  [
    'arc-angle-over-two-pi',
    {
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: 2 * Math.PI + 1 },
      props: PROPS,
    },
  ],
  [
    'arc-tilted-normal',
    {
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: 1, normal: [0, 0, -1] },
      props: PROPS,
    },
  ],

  // --- Ellipse ---
  [
    'ellipse-closed',
    {
      type: 'Ellipse',
      geom: { center: [0, 0, 0], majorAxis: [2, 0, 0], radiusRatio: 0.5, closed: true },
      props: PROPS,
    },
  ],
  [
    'ellipse-open',
    {
      type: 'Ellipse',
      geom: {
        center: [0, 0, 0],
        majorAxis: [2, 0, 0],
        radiusRatio: 0.5,
        startParam: 0,
        endParam: Math.PI / 2,
      },
      props: PROPS,
    },
  ],
  [
    'ellipse-tilted-normal',
    {
      type: 'Ellipse',
      geom: {
        center: [0, 0, 0],
        majorAxis: [2, 0, 0],
        radiusRatio: 0.5,
        closed: true,
        normal: [0, 0, 0.5],
      },
      props: PROPS,
    },
  ],

  // --- LWPolyline ---
  [
    'lwpolyline-open',
    {
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, 0, 0, 0],
          [1, 1, 0, 0, 0],
        ],
      },
      props: PROPS,
    },
  ],
  [
    'lwpolyline-elevation',
    {
      type: 'LWPolyline',
      geom: { vertices: [[0, 0, 0, 0, 0]], elevation: 1.5 },
      props: PROPS,
    },
  ],
  [
    'lwpolyline-negative-bulge-and-widths',
    {
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, -0.5, 0, 0],
          [1, 1, 0, 0.25, 0.75],
        ],
        closed: true,
      },
      props: PROPS,
    },
  ],
  [
    'lwpolyline-tilted-normal',
    {
      type: 'LWPolyline',
      geom: { vertices: [[0, 0, 0, 0, 0]], normal: [0, 0, 0.5] },
      props: PROPS,
    },
  ],

  // --- Polyline2d ---
  [
    'polyline2d',
    {
      type: 'Polyline2d',
      geom: {
        vertices: [
          [0, 0, 0],
          [1, 1, 0.25],
        ],
      },
      props: PROPS,
    },
  ],
  [
    'polyline2d-closed-with-elevation',
    {
      type: 'Polyline2d',
      geom: { vertices: [[0, 0, 0], [1, 1, 0.25]], closed: true, elevation: 2.5 },
      props: PROPS,
    },
  ],

  // --- Polyline3d ---
  [
    'polyline3d',
    {
      type: 'Polyline3d',
      geom: {
        vertices: [
          [0, 0, 0],
          [1, 1, 1],
        ],
      },
      props: PROPS,
    },
  ],
  [
    'polyline3d-closed',
    {
      type: 'Polyline3d',
      geom: {
        vertices: [
          [0, 0, 0],
          [1, 1, 1],
        ],
        closed: true,
      },
      props: PROPS,
    },
  ],

  // --- Text ---
  [
    'text-width-factor',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        widthFactor: 0.8,
      },
      props: PROPS,
    },
  ],
  [
    'text-oblique',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        oblique: -0.175,
      },
      props: PROPS,
    },
  ],
  [
    'text-halign-with-align-point',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        hAlign: 2,
        alignPoint: [1, 2, 3],
      },
      props: PROPS,
    },
  ],
  [
    'text-valign-with-align-point',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        vAlign: 3,
        alignPoint: [1, 2, 3],
      },
      props: PROPS,
    },
  ],
  [
    'text-halign-and-height-key-order',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 2.5,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        hAlign: 1,
        alignPoint: [1, 2, 0],
      },
      props: PROPS,
    },
  ],
  [
    'text-left-align-point-dropped',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 2.5,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        hAlign: 0,
        vAlign: 0,
        alignPoint: [1, 2, 0],
      },
      props: PROPS,
    },
  ],
  [
    'text-mirror-x',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        mirrorX: true,
      },
      props: PROPS,
    },
  ],
  [
    'text-mirror-y',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        mirrorY: true,
      },
      props: PROPS,
    },
  ],
  [
    'text-mirror-xy',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        mirrorX: true,
        mirrorY: true,
      },
      props: PROPS,
    },
  ],
  [
    'text-tilted-normal',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        normal: [0, 0, 0.5],
      },
      props: PROPS,
    },
  ],
  [
    'text-negative-rotation',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: -Math.PI / 4,
        contents: 'x',
        style: 'standard',
      },
      props: PROPS,
    },
  ],
  [
    'text-rotation-over-two-pi',
    {
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 2 * Math.PI + 0.5,
        contents: 'x',
        style: 'standard',
      },
      props: PROPS,
    },
  ],
  [
    'text-vietnamese-decomposed',
    {
      type: 'Text',
      geom: {
        position: [100, 200, 0],
        height: 2.5,
        rotation: 0,
        contents: 'Nha\u0300 A',
        style: 'Standard',
      },
      props: PROPS,
    },
  ],
  [
    'text-empty-contents',
    {
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: '', style: 'standard' },
      props: PROPS,
    },
  ],

  // --- MText ---
  [
    'mtext',
    {
      type: 'MText',
      geom: {
        location: [0, 0, 0],
        height: 2.5,
        rotation: 0,
        contents: 'D\u00f2ng 1\\PD\u00f2ng 2',
        style: 'Standard',
      },
      props: PROPS,
    },
  ],
  [
    'mtext-width-and-attachment',
    {
      type: 'MText',
      geom: {
        location: [0, 0, 0],
        width: 100,
        height: 2.5,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        attachment: 5,
      },
      props: PROPS,
    },
  ],
  [
    'mtext-format-codes',
    {
      type: 'MText',
      geom: {
        location: [0, 0, 0],
        height: 2.5,
        rotation: 0,
        contents: '{\\fArial|b0|i0;Ch\u1EEB \u0111\u1EADm}',
        style: 'standard',
      },
      props: PROPS,
    },
  ],
];

const entities = ENTITIES.map(([name, input]) => {
  const { body, hash } = entityToBlob(input);
  return { name, in: input, body, hash };
});

// ---------------------------------------------------------------- rejects
const REJECTS = [
  [
    'circle-radius-null',
    'entity',
    { type: 'Circle', geom: { center: [0, 0, 0], radius: null }, props: PROPS },
    'bad_object',
  ],
  [
    'line-coordinate-null',
    'entity',
    { type: 'Line', geom: { start: [null, 0, 0], end: [1, 1, 0] }, props: PROPS },
    'bad_object',
  ],
  [
    'line-coordinate-out-of-range',
    'entity',
    { type: 'Line', geom: { start: [1e10, 0, 0], end: [1, 1, 0] }, props: PROPS },
    'number_out_of_range',
  ],
  [
    'circle-radius-zero',
    'entity',
    { type: 'Circle', geom: { center: [0, 0, 0], radius: 0 }, props: PROPS },
    'bad_object',
  ],
  [
    'circle-radius-negative',
    'entity',
    { type: 'Circle', geom: { center: [0, 0, 0], radius: -1 }, props: PROPS },
    'bad_object',
  ],
  [
    'line-missing-end',
    'entity',
    { type: 'Line', geom: { start: [0, 0, 0] }, props: PROPS },
    'bad_object',
  ],
  [
    'text-height-not-a-number',
    'entity',
    {
      type: 'Text',
      geom: { position: [0, 0, 0], height: 'x', rotation: 0, contents: 'x', style: 'standard' },
      props: PROPS,
    },
    'bad_object',
  ],
  [
    'ellipse-radius-ratio-zero',
    'entity',
    {
      type: 'Ellipse',
      geom: { center: [0, 0, 0], majorAxis: [1, 0, 0], radiusRatio: 0, closed: true },
      props: PROPS,
    },
    'bad_object',
  ],
  [
    'ellipse-radius-ratio-too-big',
    'entity',
    {
      type: 'Ellipse',
      geom: { center: [0, 0, 0], majorAxis: [1, 0, 0], radiusRatio: 1.000000001, closed: true },
      props: PROPS,
    },
    'bad_object',
  ],
  [
    'mtext-attachment-zero',
    'entity',
    {
      type: 'MText',
      geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', attachment: 0 },
      props: PROPS,
    },
    'bad_object',
  ],
  [
    'mtext-attachment-ten',
    'entity',
    {
      type: 'MText',
      geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', attachment: 10 },
      props: PROPS,
    },
    'bad_object',
  ],
  [
    'invalid-color',
    'entity',
    {
      type: 'Point',
      geom: { position: [0, 0, 0] },
      props: { color: 'xanh', linetype: 'bylayer', lineweight: 'bylayer' },
    },
    'bad_object',
  ],
  [
    'invalid-lineweight',
    'entity',
    {
      type: 'Point',
      geom: { position: [0, 0, 0] },
      props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'lw:212' },
    },
    'bad_object',
  ],
  [
    'unsupported-type',
    'entity',
    { type: 'Hatch', layer: 'NHA' },
    'bad_object',
  ],
  [
    'text-style-with-control-char',
    'entity',
    {
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'a\u0007b' },
      props: PROPS,
    },
    'bad_object',
  ],

  [
    'text-halign-without-align-point',
    'entity',
    {
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', hAlign: 1 },
      props: PROPS,
    },
    'bad_object',
  ],
  [
    'body-text-halign-without-align-point',
    'body',
    '{"geom":{"contents":"x","hAlign":1,"height":1000000,"position":[0,0,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
    'bad_object',
  ],
  [
    'body-text-align-point-without-halign',
    'body',
    '{"geom":{"alignPoint":[0,0,0],"contents":"x","height":1000000,"position":[0,0,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
    'bad_object',
  ],

  ['body-not-json', 'body', '{khong phai JSON', 'not_canonical'],
  ['body-with-whitespace', 'body', '{"a": 1}', 'not_canonical'],
  ['body-with-negative-zero', 'body', '{"a":-0}', 'not_canonical'],
  ['body-with-non-integer', 'body', '{"a":1.5}', 'not_canonical'],
  ['body-with-null', 'body', '{"a":null}', 'not_canonical'],
  ['body-with-lone-surrogate', 'body', '{"a":"\\ud800"}', 'not_canonical'],
  ['body-with-duplicate-key', 'body', '{"a":1,"a":2}', 'not_canonical'],
  ['body-with-escaped-solidus', 'body', '{"a":"\\/"}', 'not_canonical'],
  [
    'body-with-wrong-schema',
    'body',
    '{"geom":{"position":[0,0,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Hatch","v":1}',
    'bad_object',
  ],
  [
    'body-with-default-normal-present',
    'body',
    '{"geom":{"center":[0,0,0],"normal":[0,0,1000000000],"radius":1000000},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Circle","v":1}',
    'bad_object',
  ],
  [
    'body-with-default-elevation-present',
    'body',
    '{"geom":{"elevation":0,"vertices":[[0,0,0]]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Polyline2d","v":1}',
    'bad_object',
  ],
];

const rejects = REJECTS.map(([name, kind, input, expected]) => {
  let thrown;
  try {
    if (kind === 'entity') {
      entityToBlob(input);
    } else {
      blobToEntity(input);
    }
  } catch (error) {
    thrown = error;
  }
  if (thrown === undefined) {
    throw new Error(`ca "${name}" phai bi tu choi nhung lai duoc chap nhan`);
  }
  if (thrown.code !== expected) {
    throw new Error(`ca "${name}": mong loi ${expected} nhung nhan ${thrown.code}`);
  }
  return { name, in: input, error: expected };
});

// ---------------------------------------------------------------- kiem tra chuan
const GOLDEN = [
  [
    'E1-line',
    '{"geom":{"end":[5000000,2000000,0],"start":[1000000,2000000,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1}',
    'ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51',
  ],
  [
    'E2-circle',
    '{"geom":{"center":[10500000,-3250000,0],"radius":2500000},"props":{"color":"aci:3","linetype":"continuous","lineweight":"lw:25"},"type":"Circle","v":1}',
    'e98b6b3199250758aefccd5103832037fe60d51bc8c0f9f4e584991569ac611b',
  ],
  [
    'E3-arc',
    '{"geom":{"center":[0,0,0],"endAngle":1570796327,"radius":1000000,"startAngle":0},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Arc","v":1}',
    '128a59f94e8d14c46688cae21174d7688ed37a58cbcecaddcfe1efecc5514b66',
  ],
  [
    'E4-lwpolyline',
    '{"geom":{"closed":true,"vertices":[[0,0,0,0,0],[10000000,0,414213562,0,0],[10000000,10000000,0,0,0]]},"props":{"color":"rgb:255,128,0","linetype":"bylayer","lineweight":"bylayer"},"type":"LWPolyline","v":1}',
    '360234e1ba8ae4ee9bd8ad0987bb5a3ac3ba3bac34d55e1d955b8eda96ac7f9f',
  ],
  [
    'E5-text',
    '{"geom":{"contents":"Nh\u00e0 A","height":2500000,"position":[100000000,200000000,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
    '57b1b876845efe6f3289f8d7f4297932a1a218987de9aa6b248e917ed227fb72',
  ],
];

for (const [name, body, hash] of GOLDEN) {
  const found = entities.find((item) => item.name === name);
  if (found === undefined) {
    throw new Error(`khong tim thay ca chuan ${name}`);
  }
  if (found.body !== body) {
    throw new Error(`${name}: than body lech\n  mong: ${body}\n  thuc: ${found.body}`);
  }
  if (found.hash !== hash) {
    throw new Error(`${name}: ma bam lech\n  mong: ${hash}\n  thuc: ${found.hash}`);
  }
}

// dang phan ra va dang to hop phai cho cung than blob
const composed = entities.find((item) => item.name === 'E5-text');
const decomposed = entities.find((item) => item.name === 'text-vietnamese-decomposed');
if (composed.body !== decomposed.body || composed.hash !== decomposed.hash) {
  throw new Error('chuoi Viet co dau o dang phan ra va dang to hop phai cho cung than blob');
}

// ---------------------------------------------------------------- ghi file
mkdirSync(outDir, { recursive: true });

const files = [
  ['numbers.json', numbers],
  ['strings.json', strings],
  ['entities.json', entities],
  ['rejects.json', rejects],
];

for (const [file, data] of files) {
  const text = `${JSON.stringify(data, null, 2)}\n`;
  writeFileSync(join(outDir, file), text, { encoding: 'utf8' });
  console.log(`${file}: ${data.length} ca`);
}

console.log(`da ghi vao ${outDir}`);
