import test from 'node:test';
import assert from 'node:assert/strict';
import { paraCelular, gesto, rolagem, teclaDoMac, migalhas, tamanho, filtrarApps, rotulosAparelhos, podeApagar } from '../../src/js/communication/elo-espelho-core.js';

test('ponto na imagem vira pixel do celular', () => {
  const caixa = { left: 10, top: 20, width: 270, height: 600 };
  assert.deepEqual(paraCelular(145, 320, caixa, { w: 1080, h: 2400 }), { x: 540, y: 1200 });
  assert.equal(paraCelular(0, 0, caixa, { w: 1080, h: 2400 }), null); // fora da imagem
  assert.equal(paraCelular(50, 50, { left: 0, top: 0, width: 0, height: 0 }, { w: 1, h: 1 }), null);
});

test('toque, toque longo e arrasto', () => {
  assert.deepEqual(gesto({ x: 5, y: 5 }, { x: 8, y: 7 }, 120), { tipo: 'toque', x: 5, y: 5 });
  assert.equal(gesto({ x: 5, y: 5 }, { x: 6, y: 5 }, 800).tipo, 'longo');
  const a = gesto({ x: 0, y: 1000 }, { x: 0, y: 200 }, 30);
  assert.equal(a.tipo, 'arrasto'); assert.equal(a.ms, 80);
  assert.equal(gesto({ x: 0, y: 0 }, { x: 20, y: 0 }, 100, 29).tipo, 'toque'); // tela reduzida: tremor de 20 px do celular ainda é toque
});

test('rodinha rola no meio da tela', () => {
  const r = rolagem(100, { w: 1000, h: 2000 });
  assert.equal(r.x, 500); assert.equal(r.y, 1000); assert.ok(r.y2 < r.y); // rolar para baixo: dedo sobe
  assert.ok(rolagem(-99999, { w: 1000, h: 2000 }).y2 <= 1800);
});

test('teclas do Mac', () => {
  assert.deepEqual(teclaDoMac({ key: 'Escape' }), { tecla: 'voltar' });
  assert.deepEqual(teclaDoMac({ key: 'a' }), { texto: 'a' });
  assert.equal(teclaDoMac({ key: 'c', metaKey: true }), null);
  assert.equal(teclaDoMac({ key: 'Shift' }), null);
});

test('migalhas, tamanho e filtro de apps', () => {
  assert.deepEqual(migalhas('/sdcard/DCIM/Camera').map((m) => m.nome), ['Armazenamento interno', 'DCIM', 'Camera']);
  assert.equal(migalhas('/sdcard/DCIM/Camera')[2].caminho, '/sdcard/DCIM/Camera');
  assert.equal(tamanho(512), '512 B'); assert.equal(tamanho(1536), '1,5 KB'); assert.equal(tamanho(50 * 1024 * 1024), '50 MB');
  const apps = [{ nome: 'Câmera', pacote: 'com.x.camera', sistema: true }, { nome: 'WhatsApp', pacote: 'com.whatsapp', sistema: false }];
  assert.deepEqual(filtrarApps(apps, '', false).map((a) => a.nome), ['WhatsApp']);
  assert.deepEqual(filtrarApps(apps, 'camera', true).map((a) => a.nome), ['Câmera']);
});

test('rótulo dos aparelhos desempata modelos iguais', () => {
  const a = { serie: 'R58M12ABC', modelo: 'Pixel 8', wifi: false }, b = { serie: '192.168.0.5:37851', modelo: 'Pixel 8', wifi: true }, c = { serie: 'R58M99XYZ', modelo: 'Pixel 8', wifi: false };
  assert.deepEqual(rotulosAparelhos([a, b]), ['Pixel 8 · cabo', 'Pixel 8 · Wi‑Fi']);
  assert.deepEqual(rotulosAparelhos([a, c]), ['Pixel 8 · cabo (…2ABC)', 'Pixel 8 · cabo (…9XYZ)']);
  assert.deepEqual(rotulosAparelhos([b, { ...b, serie: 'adb-R5._adb-tls-connect._tcp' }]), ['Pixel 8 · Wi‑Fi (192.168.0.5:37851)', 'Pixel 8 · Wi‑Fi (adb-R5)']);
  assert.deepEqual(rotulosAparelhos([{ serie: 'x', modelo: '', wifi: false }]), ['Android · cabo']);
});

test('a pasta Android da raiz não vai para a lixeira', () => {
  assert.equal(podeApagar('/sdcard', 'Android'), false);
  assert.equal(podeApagar('/sdcard', 'DCIM'), true);
  assert.equal(podeApagar('/sdcard/Download', 'Android'), true);
});
