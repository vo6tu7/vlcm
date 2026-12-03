const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
// Playwright chỉ cần cho test render UI bằng trình duyệt thật. Bản cài gọn
// (npm install --omit=dev) không có gói này; test UI sẽ tự bỏ qua.
let chromium = null;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const { Writer } = require('../src/network/codec.cjs');

const sourceDir = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src');
const detailChunkPath = path.join(sourceDir, 'chunk-D4TFO44D.js');
const mainPath = path.join(sourceDir, 'main.js');

function extractClass(filename, functionNames, variableName) {
  const source = fs.readFileSync(filename, 'utf8');
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const nodes = ast.body.filter(node => node.type === 'FunctionDeclaration' && functionNames.includes(node.id.name));
  assert.equal(nodes.length, functionNames.length, 'source decoder functions exist');
  const decoderContext = vm.createContext({});
  vm.runInContext(nodes.map(node => source.slice(node.start, node.end)).join('\n'), decoderContext);
  const decoded = source.replace(/b\((0x[0-9a-f]+)\)/g,
    (_match, hex) => JSON.stringify(decoderContext.b(parseInt(hex, 16))));
  const decodedAst = acorn.parse(decoded, { ecmaVersion: 'latest', sourceType: 'module' });
  const declaration = decodedAst.body.find(node => node.type === 'VariableDeclaration'
    && node.declarations.some(item => item.id.name === variableName));
  assert.ok(declaration, `shipped ${variableName} declaration exists`);
  const item = declaration.declarations.find(item => item.id.name === variableName);
  return decoded.slice(item.init.start, item.init.end);
}

function extractDecodedClassMethod(filename, variableName, methodName) {
  const source = fs.readFileSync(filename, 'utf8');
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const decoderNodes = ast.body.filter(node => node.type === 'FunctionDeclaration' && ['a', 'b'].includes(node.id.name));
  const decoderContext = vm.createContext({});
  vm.runInContext(decoderNodes.map(node => source.slice(node.start, node.end)).join('\n'), decoderContext);
  const decoded = source.replace(/b\((0x[0-9a-f]+)\)/g,
    (_match, hex) => JSON.stringify(decoderContext.b(parseInt(hex, 16))));
  const decodedAst = acorn.parse(decoded, { ecmaVersion: 'latest', sourceType: 'module' });
  const declaration = decodedAst.body.find(node => node.type === 'VariableDeclaration'
    && node.declarations.some(item => item.id.name === variableName));
  const item = declaration.declarations.find(item => item.id.name === variableName);
  const classExpression = item.init;
  const method = classExpression.body.body.find(node => node.type === 'MethodDefinition'
    && node.key.type === 'Literal' && node.key.value === methodName);
  assert.ok(method, `shipped ${methodName} method exists`);
  const parameters = method.value.params.map(parameter => decoded.slice(parameter.start, parameter.end)).join(',');
  return `function(${parameters})${decoded.slice(method.value.body.start, method.value.body.end)}`;
}

function encodeDetail() {
  const writer = new Writer();
  writer.i32(17).u8(2 | 8).str('Hệ Thống').str('Báo test').str('Dòng đầu 😀\nDòng hai\nDòng cuối')
    .u32(1790000000).u32(1792592000).f64(123).i32(4).i32(0).f64(0).u8(0).u8(3);
  writer.i32(2002).i32(2).u8(1).i32(2003).i32(1).u8(1).i32(2004).i32(5).u8(1);
  writer.i32(0).u8(0).u8(0).u16(5);
  return writer.bytes();
}

function parseActualDetail(bytes) {
  const source = fs.readFileSync(detailChunkPath, 'utf8');
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const names = ['a', 'b', 'pt'];
  const functions = names.map(name => {
    const node = ast.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === name);
    assert.ok(node, `shipped Detail parser helper ${name}`);
    return source.slice(node.start, node.end);
  }).join('\n');
  class Reader {
    constructor(data) { this.data = data; this.offset = 0; this.left = data.length; this.bad = false; }
    take(length) { assert.ok(length <= this.left); const offset = this.offset; this.offset += length; this.left -= length; return offset; }
    u8() { return this.data.readUInt8(this.take(1)); }
    u16() { return this.data.readUInt16BE(this.take(2)); }
    i32() { return this.data.readInt32BE(this.take(4)); }
    u32() { return this.data.readUInt32BE(this.take(4)); }
    f64() { return this.data.readDoubleBE(this.take(8)); }
    str() { const length = this.u16(), offset = this.take(length); return this.data.toString('utf8', offset, offset + length); }
  }
  const context = vm.createContext({ c: reader => assert.equal(reader.left, 0), d: () => assert.fail('no instance extension expected') });
  const parser = vm.runInContext(functions + '\npt', context);
  const reader = new Reader(bytes), detail = parser(reader);
  assert.equal(reader.left, 0);
  return JSON.parse(JSON.stringify(detail));
}

test('shipped mail Detail renderer shows UTF-8 body and exact attachment claim state in headless Edge', async t => {
  if (!chromium) return t.skip('playwright chưa cài — chạy npm install đầy đủ để bật test UI');
  const executablePath = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if (!fs.existsSync(executablePath)) return t.skip('headless Edge executable is unavailable');

  const detail = parseActualDetail(encodeDetail());
  assert.equal(detail.body, 'Dòng đầu 😀\nDòng hai\nDòng cuối');
  assert.equal(detail.gotLines, 5);
  const renderMethod = extractDecodedClassMethod(detailChunkPath, 'U', 'renderDetail');
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage();
    const output = await page.evaluate(({ renderMethod, detail }) => {
      const node = () => document.createElement('div');
      const h = (item, name, enabled) => item.classList.toggle(name, !!enabled);
      const m = (item, value) => { item._text = value; item.textContent = value; };
      const st = m;
      const j = value => new Date(value * 1000).toISOString();
      const J = () => 'Còn 30 ngày';
      const g = { Read: 1, Gift: 2, Claimed: 4, System: 8, Pinned: 16 };
      const y = { Items: 1, Copper: 2, Gold: 4, Locked: 8, Exp: 16, Zhenqi: 32 };
      const r = new Proxy({}, { get: (_target, key) => String(key) });
      const f = (face, _definition, _options) => { face.icon = ''; };
      const W = value => String(value);
      const Q = 39, C = 8;
      const renderDetail = new Function('h', 'm', 'j', 'J', 'g', 'y', 'r', 'st', 'f', 'W', 'Q', 'C', 'F', 'V', 'Y', 'K', `return ${renderMethod}`)(h, m, j, J, g, y, r, st, f, W, Q, C, 90, 60, 70, 80);
      const store = {
        rows: [{ id: detail.id, flags: detail.flags }],
        ticked: new Map(), counts: { total: 1, unread: 1, gifts: 1 }, boxMax: 100, page: 1, pages: 1,
        details: new Map([[detail.id, detail]]),
        setTick() {}, claimAll() {}, removeRead() {}, readAll() {}, tickedGift() { return false; },
        pageTicked() { return false; }, tickPage() {}, clearTicks() {}, claimMany() {}, claim() {},
        requestPage() {}, read() {}, claimItem(id, index) { this.lastClaim = [id, index]; }, remove() {}, removeMany() {},
        closed() {}, opened() {},
      };
      const ui = {
        store, picked: detail.id, nowSec: () => 1790000000, hideTip() {},
        pane: node(), hint: node(), dFrom: node(), dTitle: node(), dTime: node(),
        dBody: node(), bodyView: node(), bodyScroll: { height: 0, node: node(), update() {} },
        giftLabel: node(), giftLine: node(), strip: node(), slots: Array.from({ length: C }, () => ({ item: null, node: node(), face: { icon: '' } })),
        stripId: 0, stripN: 0, stripScroll: { update() {} },
        moneyChips: Object.fromEntries(['copper', 'gold', 'locked', 'exp', 'zhenqi'].map(key => [key, { node: node(), value: node() }])),
        defOf: id => ({ id }), renderButtons() {},
      };
      renderDetail.call(ui);
      return {
        bodyText: ui.dBody.textContent,
        itemText: detail.items.map((_item, index) => ({
          claimable: ui.slots[index].node.classList.contains('is-claimable'),
          got: ui.slots[index].node.classList.contains('is-got'),
        })),
        tailValues: { zhenqi: detail.zhenqi, gotLines: detail.gotLines },
      };
    }, { renderMethod, detail });

    assert.equal(output.bodyText, detail.body, 'actual UI inserts decoded mail body as visible text');
    assert.deepEqual(output.itemText, [
      { claimable: false, got: true }, { claimable: true, got: false }, { claimable: false, got: true },
    ]);
    assert.deepEqual(output.tailValues, { zhenqi: 0, gotLines: 5 });
  } finally {
    await browser.close();
  }
});

test('shipped mail controller keeps cached gotLines stale after a successful Result-only ClaimItem', () => {
  const classSource = extractClass(mainPath, ['a', 'b'], 'ky');
  // This assertion records an observed client behavior, not intended behavior:
  // ClaimItem Result updates row flags but does not patch/invalidate Detail cache.
  assert.match(classSource, /\["ClaimItem"\][\s\S]*?al2\["code"\]===at\["Gone"\]/);
  const claimItemStart = classSource.indexOf('case as["ClaimItem"]');
  const claimItemEnd = classSource.indexOf('case as["ReadAll"]', claimItemStart);
  const claimItemCase = classSource.slice(claimItemStart, claimItemEnd);
  assert.match(claimItemCase, /onRow/);
  assert.doesNotMatch(claimItemCase, /onDetail|gotLines|details\["delete"\]|this\["read"\]/);
});
