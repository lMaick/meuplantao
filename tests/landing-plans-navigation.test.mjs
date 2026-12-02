import assert from "node:assert/strict";
import test from "node:test";
import { revisitPlansSection } from "../src/components/landing/plans-navigation.ts";

test("Planos mantém a navegação inicial e volta à seção em um novo toque", (t) => {
  const location = { hash: "" };
  const requestAnimationFrame = t.mock.fn();
  const section = { scrollIntoView: t.mock.fn(), focus: t.mock.fn() };
  const preventDefault = t.mock.fn();
  globalThis.window = { location, requestAnimationFrame };
  globalThis.document = { getElementById: (id) => id === "preco" ? section : null };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });

  revisitPlansSection({ preventDefault });
  assert.equal(preventDefault.mock.callCount(), 0);
  assert.equal(requestAnimationFrame.mock.callCount(), 0);

  location.hash = "#preco";
  revisitPlansSection({ preventDefault });
  assert.equal(preventDefault.mock.callCount(), 1);
  assert.equal(requestAnimationFrame.mock.callCount(), 1);
  assert.equal(section.scrollIntoView.mock.callCount(), 0);

  const [scrollAfterMenuCloses] = requestAnimationFrame.mock.calls[0].arguments;
  scrollAfterMenuCloses();
  assert.deepEqual(section.scrollIntoView.mock.calls[0].arguments, [{ block: "start" }]);
  assert.deepEqual(section.focus.mock.calls[0].arguments, [{ preventScroll: true }]);
});
