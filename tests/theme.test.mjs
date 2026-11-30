import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const providerSource = fs.readFileSync("src/components/theme/theme-provider.tsx", "utf8");
const utilsSource = fs.readFileSync("src/components/theme/theme-utils.ts", "utf8");
const layoutSource = fs.readFileSync("src/app/layout.tsx", "utf8");
const toggleSource = fs.readFileSync("src/components/theme/theme-toggle.tsx", "utf8");
const settingsSource = fs.readFileSync("src/app/configuracoes/page.tsx", "utf8");

test("theme provider persists all supported themes", () => {
  assert.match(utilsSource, /meuplantao:theme/);
  assert.match(providerSource, /localStorage\.getItem\(THEME_STORAGE_KEY\)/);
  assert.match(providerSource, /localStorage\.setItem\(THEME_STORAGE_KEY, nextTheme\)/);
  assert.match(providerSource, /storedTheme === "light" \|\| storedTheme === "dark" \|\| storedTheme === "system"/);
});

test("theme provider applies and removes the dark class", () => {
  assert.match(providerSource, /classList\.toggle\("dark", resolvedTheme === "dark"\)/);
  assert.match(providerSource, /prefers-color-scheme: dark/);
  assert.match(providerSource, /addEventListener\("change", handleSystemThemeChange\)/);
});

test("layout installs the anti-FOUC script and provider", () => {
  assert.match(layoutSource, /suppressHydrationWarning/);
  assert.match(layoutSource, /localStorage\.getItem\("meuplantao:theme"\)/);
  assert.match(layoutSource, /document\.documentElement\.classList\.toggle\("dark", resolved === "dark"\)/);
  assert.match(layoutSource, /<ThemeProvider>/);
});

test("theme toggle exposes accessible light, dark, and system controls", () => {
  assert.match(toggleSource, /Sun/);
  assert.match(toggleSource, /Moon/);
  assert.match(toggleSource, /Monitor/);
  assert.match(toggleSource, /role="radiogroup"/);
  assert.match(toggleSource, /role="radio"/);
  assert.match(toggleSource, /aria-checked=\{selected\}/);
  assert.match(settingsSource, /<ThemeToggle \/>/);
});

test("getToggledTheme provides direct 1-click deterministic toggle", async () => {
  const { getToggledTheme } = await import("../src/components/theme/theme-utils.ts");
  assert.equal(getToggledTheme("dark", "dark"), "light");
  assert.equal(getToggledTheme("light", "light"), "dark");
  assert.equal(getToggledTheme("system", "dark"), "light");
  assert.equal(getToggledTheme("system", "light"), "dark");
});

test("getResolvedTheme correctly handles system and explicit themes", async () => {
  const { getResolvedTheme } = await import("../src/components/theme/theme-utils.ts");
  assert.equal(getResolvedTheme("system", "dark"), "dark");
  assert.equal(getResolvedTheme("system", "light"), "light");
  assert.equal(getResolvedTheme("dark", "light"), "dark");
  assert.equal(getResolvedTheme("light", "dark"), "light");
});

test("AppShell: compact theme toggle in sidebar and mobile drawer, not in the mobile header", () => {
  const shellSource = fs.readFileSync("src/components/ui/app-shell.tsx", "utf8");
  // Desktop sidebar has compact toggle
  assert.match(shellSource, /<aside[\s\S]*?<ThemeToggle compact \/>[\s\S]*?<\/aside>/);
  const asideMatch = shellSource.match(/<aside[\s\S]*?<\/aside>/);
  assert.ok(asideMatch, "Sidebar desktop must exist");
  assert.doesNotMatch(asideMatch[0], /<ThemeToggle \/>/, "Sidebar must not contain full ThemeToggle");

  // Mobile header keeps only greeting, subscription and menu (theme moved to drawer)
  const headerMatch = shellSource.match(/<header[\s\S]*?<\/header>/);
  assert.ok(headerMatch, "Mobile header must exist");
  assert.doesNotMatch(headerMatch[0], /<ThemeToggle/, "Mobile header não deve ter ThemeToggle");

  // Drawer has exactly one compact toggle (no full radiogroup)
  const drawerBlock = shellSource.match(/role="dialog"[\s\S]*?<\/div>\s*<\/div>\s*\)/);
  assert.ok(drawerBlock, "Drawer mobile deve existir");
  assert.match(drawerBlock[0], /<ThemeToggle compact \/>/, "Drawer deve ter o ThemeToggle compacto");
  assert.doesNotMatch(drawerBlock[0], /<ThemeToggle \/>/, "Drawer não deve ter ThemeToggle completo");
});

