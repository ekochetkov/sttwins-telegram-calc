export const APP_NAME = "Гонорар команды";

export const FORMULA_FEE = "Гонорар = M · (Баллы² / Поездки)";
export const FORMULA_POINTS = "Баллы = √(Гонорар · Поездки / M)";
export const FORMULA_TRIPS = "Поездки = M · Баллы² / Гонорар";

export function threshold(maxPoints) {
  return 0.5 * maxPoints;
}

export function determineM(points, maxPoints) {
  const t = threshold(maxPoints);
  return points >= t ? 100 : 25;
}

export function roundFee(value) {
  return Math.round(value);
}

export function validateCommon({ maxPoints }) {
  const errors = {};
  if (!Number.isFinite(maxPoints)) errors.maxPoints = "Введите максимальные баллы.";
  else if (maxPoints <= 0) errors.maxPoints = "Максимальные баллы должны быть > 0.";
  return errors;
}

export function validateDirect({ points, trips, maxPoints }, { requireIntegerTrips } = {}) {
  const errors = { ...validateCommon({ maxPoints }) };

  if (!Number.isFinite(points)) errors.points = "Введите баллы.";
  else if (points < 0) errors.points = "Баллы должны быть ≥ 0.";

  if (!Number.isFinite(trips)) errors.trips = "Введите поездки.";
  else if (trips <= 0) errors.trips = "Поездки должны быть > 0.";
  else if (requireIntegerTrips && !Number.isInteger(trips)) errors.trips = "Поездки должны быть целым числом.";

  if (Number.isFinite(points) && Number.isFinite(maxPoints) && maxPoints > 0 && points > maxPoints) {
    errors.points = "Баллы не могут превышать максимальные.";
  }

  return errors;
}

export function validateFindPoints({ fee, trips, maxPoints }, { requireIntegerTrips } = {}) {
  const errors = { ...validateCommon({ maxPoints }) };

  if (!Number.isFinite(fee)) errors.fee = "Введите гонорар.";
  else if (fee < 0) errors.fee = "Гонорар должен быть ≥ 0.";

  if (!Number.isFinite(trips)) errors.trips = "Введите поездки.";
  else if (trips <= 0) errors.trips = "Поездки должны быть > 0.";
  else if (requireIntegerTrips && !Number.isInteger(trips)) errors.trips = "Поездки должны быть целым числом.";

  return errors;
}

export function validateFindTrips({ points, fee, maxPoints }) {
  const errors = { ...validateCommon({ maxPoints }) };

  if (!Number.isFinite(points)) errors.points = "Введите баллы.";
  else if (points < 0) errors.points = "Баллы должны быть ≥ 0.";

  if (!Number.isFinite(fee)) errors.fee = "Введите гонорар.";
  else if (fee < 0) errors.fee = "Гонорар должен быть ≥ 0.";
  else if (fee === 0) errors.fee = "Для вычисления поездок гонорар должен быть > 0.";

  if (Number.isFinite(points) && Number.isFinite(maxPoints) && maxPoints > 0 && points > maxPoints) {
    errors.points = "Баллы не могут превышать максимальные.";
  }

  return errors;
}

export function calcFee({ points, trips, maxPoints }) {
  const M = determineM(points, maxPoints);
  const raw = (M * (points ** 2)) / trips;
  return { fee: roundFee(raw), raw, M };
}

export function solvePoints({ fee, trips, maxPoints }) {
  const t = threshold(maxPoints);
  const candidates = [25, 100].map((M) => {
    const points = Math.sqrt((fee * trips) / M);
    return { M, points };
  });

  const valid = candidates.filter(({ M, points }) => {
    if (!Number.isFinite(points) || points < 0) return false;
    if (points > maxPoints) return false;
    if (M === 100) return points >= t;
    return points < t;
  });

  // если оба валидны, оставляем оба; если нет — пусто
  return { threshold: t, candidates, valid };
}

export function calcTrips({ points, fee, maxPoints }) {
  const M = determineM(points, maxPoints);
  const trips = (M * (points ** 2)) / fee;
  return { trips, M };
}

export function formatNumber(value, { maxFractionDigits = 6 } = {}) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: maxFractionDigits }).format(value);
}

export function runSpecTests() {
  const tests = [];
  const assertEq = (name, got, expected) => tests.push({ name, ok: got === expected, got, expected });

  // Прямой расчёт
  assertEq("Fee: 22/44 max=22", calcFee({ points: 22, trips: 44, maxPoints: 22 }).fee, 1100);
  assertEq("Fee: 12/28 max=22", calcFee({ points: 12, trips: 28, maxPoints: 22 }).fee, 514);
  assertEq("Fee: 4/43 max=22", calcFee({ points: 4, trips: 43, maxPoints: 22 }).fee, 9);

  // Обратный расчёт (баллы)
  const s = solvePoints({ fee: 1100, trips: 44, maxPoints: 22 });
  const has22 = s.valid.some((v) => Math.abs(v.points - 22) < 1e-9);
  tests.push({ name: "Points: 1100 & 44 -> 22", ok: has22, got: s.valid.map((v) => v.points), expected: [22] });

  // Проверка порога
  assertEq("M: max=22 points=10", determineM(10, 22), 25);
  assertEq("M: max=22 points=11", determineM(11, 22), 100);

  return tests;
}

