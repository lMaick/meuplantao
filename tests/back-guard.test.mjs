import assert from "node:assert/strict";
import test from "node:test";
import { bindBackGuard } from "../src/lib/shifts/use-back-guard.ts";

function phone() {
  const tab = new EventTarget();
  const stack = [{ route: "inicio" }, { route: "agenda" }];
  const steps = [];
  function back() {
    stack.pop();
    tab.dispatchEvent(Object.assign(new Event("popstate"), { state: stack.at(-1) }));
  }
  tab.history = {
    get state() { return stack.at(-1); },
    pushState(state) {
      steps.push("push");
      stack.push(state);
    },
    back() {
      steps.push("back");
      back();
    },
  };
  return { tab, steps, back };
}

test("Voltar fecha o editor sem empilhar nem recuar outra vez, e o segundo volta ao Início", () => {
  const { tab, steps, back } = phone();
  let closed = 0;
  const dispose = bindBackGuard(tab, () => { closed++; });
  back();
  dispose();
  assert.equal(closed, 1);
  assert.deepEqual(tab.history.state, { route: "agenda" });
  assert.deepEqual(steps, ["push"]);
  back();
  assert.equal(tab.history.state.route, "inicio");
  assert.equal(closed, 1);
});

test("com descarte pendente o Voltar preserva o editor até a escolha explícita", () => {
  const { tab, steps, back } = phone();
  const dispose = bindBackGuard(tab, () => "keep-open");
  back();
  back();
  assert.deepEqual(steps, ["push", "push", "push"]);
  dispose();
  assert.deepEqual(steps, ["push", "push", "push", "back"]);
  assert.deepEqual(tab.history.state, { route: "agenda" });
  back();
  assert.equal(tab.history.state.route, "inicio");
});

test("fechar pelo botão três vezes não deixa páginas extras no histórico", () => {
  const { tab, back } = phone();
  for (let i = 0; i < 3; i++) {
    const dispose = bindBackGuard(tab, () => assert.fail("não era um gesto de Voltar"));
    dispose();
  }
  back();
  assert.equal(tab.history.state.route, "inicio");
});
