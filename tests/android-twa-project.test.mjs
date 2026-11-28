import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";

const root = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), "utf8");
const PACKAGE = "pro.meuplantao.app";

describe("Projeto Android (TWA)", () => {
  test("twa-manifest abre o site com a marca origem=twa", () => {
    const m = JSON.parse(read("android/twa-manifest.json"));
    assert.equal(m.packageId, PACKAGE);
    assert.equal(m.host, "meuplantao.pro");
    // A detecção da TWA (Fase 1, sem compra no app) depende desta URL.
    assert.equal(m.startUrl, "/?origem=twa");
    assert.equal(m.signingKey.alias, "upload");
  });

  test("build.gradle usa o mesmo pacote e a mesma URL inicial", () => {
    const g = read("android/app/build.gradle");
    assert.match(g, new RegExp(`applicationId: '${PACKAGE.replace(/\./g, "\\.")}'`));
    assert.match(g, /launchUrl: '\/\?origem=twa'/);
    assert.match(g, /hostName: 'meuplantao\.pro'/);
  });

  test("assetlinks.json liga o site ao app com impressões digitais válidas", () => {
    const links = JSON.parse(read("public/.well-known/assetlinks.json"));
    assert.ok(Array.isArray(links) && links.length > 0);
    for (const l of links) {
      assert.deepEqual(l.relation, ["delegate_permission/common.handle_all_urls"]);
      assert.equal(l.target.namespace, "android_app");
      assert.equal(l.target.package_name, PACKAGE);
      assert.ok(l.target.sha256_cert_fingerprints.length > 0);
      for (const fp of l.target.sha256_cert_fingerprints) {
        assert.match(fp, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
      }
    }
  });

  test("chave de upload nunca entra no repositório", () => {
    const ignore = read("android/.gitignore");
    assert.match(ignore, /^\*\.jks$/m);
    assert.match(ignore, /^\*\.keystore$/m);
    const walk = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = new URL(e.name + (e.isDirectory() ? "/" : ""), dir);
        if (e.isDirectory()) return e.name === "build" || e.name === ".gradle" ? [] : walk(p);
        return [e.name];
      });
    const files = walk(new URL("android/", root));
    assert.deepEqual(files.filter((f) => /\.(jks|keystore|p12)$/i.test(f)), []);
  });
});
