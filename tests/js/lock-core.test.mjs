import { test } from 'node:test';
import assert from 'node:assert/strict';
import { precisaBloquear, podeTrocar, iniciaisDe, relogio, teclado, aplicarTecla } from '../../src/js/desktop/lock-core.js';

test('quando bloquear e quando oferecer Mudar usuário', () => {
  assert.equal(precisaBloquear({ has_pin: false }, [{ id: 'principal' }]), false);
  assert.equal(precisaBloquear({ has_pin: true }, [{ id: 'principal' }]), true);
  assert.equal(precisaBloquear({ has_pin: false }, [{ id: 'principal' }, { id: 'ana' }]), true);
  assert.equal(podeTrocar([{ id: 'principal' }]), false);
  assert.equal(podeTrocar([{ id: 'principal' }, { id: 'ana' }]), true);
});

test('iniciais e relógio', () => {
  assert.equal(iniciaisDe('ana lúcia prado'), 'AL');
  assert.equal(iniciaisDe('  '), '');
  const r = relogio(new Date(2025, 9, 15, 10, 43));
  assert.equal(r.hora, '10:43');
  assert.match(r.data, /^Quarta-feira, 15 de outubro de 2025$/);
});

test('teclado virtual: maiúsculas, símbolos e teclas especiais', () => {
  const t = teclado();
  assert.deepEqual(t[1].slice(0, 3), ['q', 'w', 'e']);
  assert.equal(t[3][0], '⇧'); assert.equal(t[3].at(-1), '⌫');
  assert.deepEqual(t.at(-1), ['?123', 'espaço', '↵']);
  assert.equal(teclado({ maiuscula: true })[2].at(-1), 'Ç');
  const s = teclado({ simbolos: true });
  assert.ok(s[1].includes('@')); assert.equal(s.at(-1)[0], 'ABC'); assert.ok(!s[3].includes('⇧'));
});

test('aplicar tecla respeita cursor e seleção', () => {
  assert.deepEqual(aplicarTecla('ab', 'c'), { valor: 'abc', cursor: 3, enviar: false });
  assert.deepEqual(aplicarTecla('ac', 'b', 1), { valor: 'abc', cursor: 2, enviar: false });
  assert.deepEqual(aplicarTecla('abc', '⌫'), { valor: 'ab', cursor: 2, enviar: false });
  assert.deepEqual(aplicarTecla('abcd', '⌫', 1, 3), { valor: 'ad', cursor: 1, enviar: false });
  assert.deepEqual(aplicarTecla('', '⌫'), { valor: '', cursor: 0, enviar: false });
  assert.deepEqual(aplicarTecla('a', 'espaço'), { valor: 'a ', cursor: 2, enviar: false });
  assert.equal(aplicarTecla('x', '↵').enviar, true);
  assert.deepEqual(aplicarTecla('aé', '⌫'), { valor: 'a', cursor: 1, enviar: false });
});
