import curriculum from "../data/curriculum.json" with { type: "json" };
import type { Language } from "./onboarding.ts";
export const names = ["Beginner", "Intermediate", "Advanced"];
export const stages = curriculum.levels
  .map((l) => l.units.flatMap((u) => u.activities))
  .filter((a) => a.length);
export const key = "bola.studio.v1";
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function local(): Store | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
export interface Profile {
  version: 1;
  id: string;
  updatedAt: number;
  language: Language;
  step: number;
  start: number;
  warmedUp: boolean;
  completed: string[];
  badges: string[];
  starDays: string[];
  daily: { date: string; ids: string[] };
}
export function fresh(): Profile {
  return {
    version: 1,
    id: globalThis.crypto?.randomUUID?.() ?? "device",
    updatedAt: 0,
    language: "en",
    step: 0,
    start: 1,
    warmedUp: false,
    completed: [],
    badges: [],
    starDays: [],
    daily: { date: "", ids: [] },
  };
}
function sequence(start: number) {
  return stages
    .slice(start - 1)
    .flat()
    .map((a) => a.id);
}
export function restore(store?: Store): Profile {
  try {
    const p = JSON.parse(store?.getItem(key) ?? "null");
    if (
      !p ||
      p.version !== 1 ||
      !["mr", "hi", "en"].includes(p.language) ||
      !Number.isInteger(p.step) ||
      p.step < 0 ||
      p.step > 6 ||
      !Number.isInteger(p.start) ||
      !stages[p.start - 1] ||
      !Array.isArray(p.completed) ||
      typeof p.id !== "string" ||
      !/^([a-f0-9-]{36}|device)$/.test(p.id)
    )
      return fresh();
    const ids = sequence(p.start);
    if (
      p.completed.some((id: string, i: number) => ids[i] !== id) ||
      (p.step < 6 && (p.completed.length || p.start !== 1))
    )
      return fresh();
    const completed: string[] = p.completed;
    const date = typeof p.daily?.date === "string" ? p.daily.date : "";
    const daily = completed.filter(
      (id) => Array.isArray(p.daily?.ids) && p.daily.ids.includes(id),
    );
    return {
      version: 1,
      id: p.id,
      updatedAt: Number(p.updatedAt) || 0,
      language: p.language,
      step: p.step,
      start: p.start,
      warmedUp: p.warmedUp === true || !!completed.length,
      completed,
      badges: badges(completed),
      starDays: Array.isArray(p.starDays)
        ? Array.from(
            new Set<string>(
              p.starDays.filter(
                (x: unknown) => typeof x === "string" && x.length <= 20,
              ),
            ),
          ).slice(0, Math.floor(completed.length / 5))
        : [],
      daily: { date, ids: daily },
    };
  } catch {
    return fresh();
  }
}
function badges(ids: string[]) {
  return stages.flatMap((stage, i) =>
    stage.every((a) => ids.includes(a.id)) ? [names[i] + " speaker"] : [],
  );
}
export function position(p: Profile) {
  for (let i = p.start - 1; i < stages.length; i++) {
    const index = stages[i].findIndex((a) => !p.completed.includes(a.id));
    if (index !== -1) return { level: i + 1, index, done: false };
  }
  return { level: stages.length, index: stages.at(-1)!.length - 1, done: true };
}
export function credit(p: Profile, id: string, date: string) {
  const { level, index, done } = position(p);
  if (
    done ||
    p.step !== 6 ||
    !p.warmedUp ||
    id !== stages[level - 1][index].id ||
    p.completed.includes(id)
  )
    return false;
  p.completed.push(id);
  if (p.daily.date !== date) p.daily = { date, ids: [] };
  p.daily.ids.push(id);
  if (p.daily.ids.length === 5 && !p.starDays.includes(date))
    p.starDays.push(date);
  p.badges = badges(p.completed);
  return true;
}
