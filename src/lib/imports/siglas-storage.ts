"use client";

import { useSyncExternalStore } from "react";
import { readPreference, subscribePreferences, writePreference } from "@/lib/preferences/store";
import {
  parseSiglaMemory,
  removeSiglaRule,
  serializeSiglaMemory,
  upsertSiglaRule,
  type SiglaMemory,
  type SiglaRule,
} from "@/lib/imports/schedule-parser";

export const SIGLA_MEMORY_KEY = "meuplantao:import-siglas:v1";

const EMPTY_MEMORY: SiglaMemory = {};

let cachedRaw: string | null = null;
let cachedParsed: SiglaMemory = EMPTY_MEMORY;

export function readSiglaMemory(): SiglaMemory {
  const raw = readPreference(SIGLA_MEMORY_KEY);
  if (raw === cachedRaw) return cachedParsed;
  cachedRaw = raw;
  cachedParsed = parseSiglaMemory(raw);
  return cachedParsed;
}

export function writeSiglaMemory(memory: Readonly<SiglaMemory>): boolean {
  const keys = Object.keys(memory);
  if (keys.length === 0) {
    cachedRaw = null;
    cachedParsed = EMPTY_MEMORY;
    return writePreference(SIGLA_MEMORY_KEY, null);
  }
  const serialized = serializeSiglaMemory(memory);
  cachedRaw = serialized;
  cachedParsed = { ...memory };
  return writePreference(SIGLA_MEMORY_KEY, serialized);
}

export function saveSiglaRule(rule: SiglaRule): SiglaMemory {
  const next = upsertSiglaRule(readSiglaMemory(), rule);
  writeSiglaMemory(next);
  return next;
}

export function deleteSiglaRule(code: string): SiglaMemory {
  const next = removeSiglaRule(readSiglaMemory(), code);
  writeSiglaMemory(next);
  return next;
}

export function useSiglaMemory(): SiglaMemory {
  return useSyncExternalStore(
    subscribePreferences,
    readSiglaMemory,
    () => EMPTY_MEMORY,
  );
}
