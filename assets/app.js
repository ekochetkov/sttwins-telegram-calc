import { createApp, computed, reactive, ref, watch } from "https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js";
import {
  APP_NAME,
  FORMULA_FEE,
  FORMULA_POINTS,
  FORMULA_TRIPS,
  calcFee,
  calcTrips,
  determineM,
  formatNumber,
  runSpecTests,
  solvePoints,
  threshold,
  validateDirect,
  validateFindPoints,
  validateFindTrips,
} from "./formula.js";

function getTelegram() {
  return typeof window !== "undefined" ? window.Telegram : undefined;
}

function parseNumberLike(value) {
  if (typeof value === "number") return value;
  const normalized = String(value ?? "").trim().replace(",", ".");
  if (normalized === "") return NaN;
  return Number(normalized);
}

const MODES = [
  { id: "fee", label: "Найти гонорар" },
  { id: "points", label: "Найти баллы" },
  { id: "trips", label: "Найти поездки" },
];

const STORAGE_KEY = "sttwins-telegram-calc:v1";

function safeReadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function safeWriteState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota / privacy mode
  }
}

createApp({
  setup() {
    const tg = getTelegram();
    const hasTg = !!tg?.WebApp;
    const envLabel = ref(hasTg ? "Открыто в Telegram" : "Открыто в браузере");

    const mode = ref("fee");

    const inputs = reactive({
      points: "22",
      trips: "44",
      fee: "",
      maxPoints: "100",
    });

    const options = reactive({
      requireIntegerTrips: false,
    });

    const errors = reactive({
      points: "",
      trips: "",
      fee: "",
      maxPoints: "",
    });

    const detailsOpen = ref(false);

    function resetErrors() {
      errors.points = "";
      errors.trips = "";
      errors.fee = "";
      errors.maxPoints = "";
    }

    const numbers = computed(() => ({
      points: parseNumberLike(inputs.points),
      trips: parseNumberLike(inputs.trips),
      fee: parseNumberLike(inputs.fee),
      maxPoints: parseNumberLike(inputs.maxPoints),
    }));

    const show = computed(() => {
      if (mode.value === "fee") return { points: true, trips: true, fee: false };
      if (mode.value === "points") return { points: false, trips: true, fee: true };
      return { points: true, trips: false, fee: true };
    });

    const thresholdText = computed(() => {
      const mp = numbers.value.maxPoints;
      if (!Number.isFinite(mp) || mp <= 0) return "—";
      return `${formatNumber(threshold(mp), { maxFractionDigits: 6 })} (0.5 × ${formatNumber(mp)})`;
    });

    const modeHint = computed(() => {
      if (mode.value === "fee") return `Прямой расчёт по формуле: ${FORMULA_FEE}. Итог округляется по математическим правилам.`;
      if (mode.value === "points") return `Обратный расчёт: ${FORMULA_POINTS}. Проверяем зоны M=25 и M=100 и фильтруем по порогу.`;
      return `Обратный расчёт: ${FORMULA_TRIPS}. M определяется по баллам и порогу.`;
    });

    const formulaText = computed(() => {
      if (mode.value === "fee") return FORMULA_FEE;
      if (mode.value === "points") return FORMULA_POINTS;
      return FORMULA_TRIPS;
    });

    const resultM = ref(null);
    const explainLines = ref([]);
    const copyText = ref("");

    const resultTitle = ref("—");
    const resultMeta = ref("");

    function applyErrors(obj) {
      errors.points = obj.points ?? "";
      errors.trips = obj.trips ?? "";
      errors.fee = obj.fee ?? "";
      errors.maxPoints = obj.maxPoints ?? "";
    }

    function calculate() {
      resetErrors();
      resultM.value = null;
      explainLines.value = [];
      copyText.value = "";

      const v = numbers.value;

      if (mode.value === "fee") {
        const e = validateDirect(v, options);
        applyErrors(e);
        if (Object.keys(e).length) {
          resultTitle.value = "—";
          resultMeta.value = "Исправьте ошибки во вводе.";
          return;
        }

        const { fee, raw, M } = calcFee(v);
        resultM.value = M;
        resultTitle.value = String(fee);
        resultMeta.value = `M=${M}, сырой результат: ${formatNumber(raw, { maxFractionDigits: 6 })}, округление → ${fee}`;
        copyText.value = String(fee);

        explainLines.value = [
          `Порог = 0.5 × МаксБаллы = ${formatNumber(threshold(v.maxPoints))}.`,
          `Баллы = ${formatNumber(v.points)} → M = ${M}.`,
          `Гонорар = round(M × (Баллы² / Поездки)) = round(${M} × (${formatNumber(v.points)}² / ${formatNumber(v.trips)})) = ${fee}.`,
        ];
        return;
      }

      if (mode.value === "points") {
        const e = validateFindPoints(v, options);
        applyErrors(e);
        if (Object.keys(e).length) {
          resultTitle.value = "—";
          resultMeta.value = "Исправьте ошибки во вводе.";
          return;
        }

        const solved = solvePoints(v);
        const valid = solved.valid;

        if (!valid.length) {
          resultTitle.value = "—";
          resultMeta.value = "Нет валидных решений (проверьте порог и ограничения).";
          explainLines.value = [
            `Кандидаты:`,
            ...solved.candidates.map(
              (c) => `M=${c.M}: Баллы = √(${formatNumber(v.fee)} × ${formatNumber(v.trips)} / ${c.M}) = ${formatNumber(c.points)}`
            ),
            `Фильтр: для M=100 нужно Баллы ≥ порог, для M=25 нужно Баллы < порог; и Баллы ≤ МаксБаллы.`,
          ];
          return;
        }

        resultTitle.value =
          valid.length === 1
            ? formatNumber(valid[0].points, { maxFractionDigits: 6 })
            : valid.map((x) => `${formatNumber(x.points, { maxFractionDigits: 6 })} (M=${x.M})`).join(" / ");
        resultMeta.value =
          valid.length === 1 ? `Валидное решение при M=${valid[0].M}` : `Валидных решений: ${valid.length}`;
        resultM.value = valid.length === 1 ? valid[0].M : null;
        copyText.value =
          valid.length === 1 ? formatNumber(valid[0].points, { maxFractionDigits: 6 }) : valid.map((x) => String(x.points)).join(", ");

        explainLines.value = [
          `Считаем оба варианта M и фильтруем по порогу.`,
          ...solved.candidates.map(
            (c) => `M=${c.M}: Баллы = √(Гонорар×Поездки/M) = √(${formatNumber(v.fee)}×${formatNumber(v.trips)}/${c.M}) = ${formatNumber(c.points)}`
          ),
          `Порог = ${formatNumber(solved.threshold)}.`,
          `Валидные: ${valid.map((x) => `M=${x.M} → Баллы=${formatNumber(x.points)}`).join("; ")}`,
        ];
        return;
      }

      // mode trips
      const e = validateFindTrips(v);
      applyErrors(e);
      if (Object.keys(e).length) {
        resultTitle.value = "—";
        resultMeta.value = "Исправьте ошибки во вводе.";
        return;
      }

      const { trips, M } = calcTrips(v);
      resultM.value = M;
      resultTitle.value = formatNumber(trips, { maxFractionDigits: 6 });
      resultMeta.value = `M=${M}`;
      copyText.value = String(trips);

      explainLines.value = [
        `Порог = ${formatNumber(threshold(v.maxPoints))}.`,
        `Баллы = ${formatNumber(v.points)} → M = ${M}.`,
        `Поездки = M × Баллы² / Гонорар = ${M} × ${formatNumber(v.points)}² / ${formatNumber(v.fee)} = ${formatNumber(trips)}.`,
      ];
    }

    function onSubmit() {
      calculate();
      detailsOpen.value = true;
      tg?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
    }

    function setMode(next) {
      mode.value = next;
      resetErrors();
      // маленькая авто-адаптация: очищаем "неактивное" поле
      if (next === "fee") inputs.fee = "";
      if (next === "points") inputs.points = "";
      if (next === "trips") inputs.trips = "";
      calculate();
    }

    function reset() {
      inputs.points = "22";
      inputs.trips = "44";
      inputs.fee = "";
      inputs.maxPoints = "100";
      resetErrors();
      calculate();
    }

    async function copy() {
      if (!copyText.value) return;
      try {
        await navigator.clipboard.writeText(copyText.value);
        tg?.WebApp?.showPopup?.({ title: "Скопировано", message: copyText.value, buttons: [{ type: "ok" }] });
      } catch {
        tg?.WebApp?.showAlert?.(`Значение: ${copyText.value}`);
      }
    }

    function close() {
      tg?.WebApp?.close?.();
    }

    watch([mode, () => inputs.points, () => inputs.trips, () => inputs.fee, () => inputs.maxPoints, () => options.requireIntegerTrips], () => {
      calculate();
    });

    // restore persisted state (mode + last inputs)
    const restored = safeReadState();
    if (restored && typeof restored === "object") {
      const allowedModes = new Set(MODES.map((m) => m.id));
      if (allowedModes.has(restored.mode)) mode.value = restored.mode;

      if (restored.inputs && typeof restored.inputs === "object") {
        if (restored.inputs.maxPoints !== undefined) inputs.maxPoints = String(restored.inputs.maxPoints);
        if (restored.inputs.points !== undefined) inputs.points = String(restored.inputs.points);
        if (restored.inputs.trips !== undefined) inputs.trips = String(restored.inputs.trips);
        if (restored.inputs.fee !== undefined) inputs.fee = String(restored.inputs.fee);
      }

      if (restored.options && typeof restored.options === "object") {
        if (typeof restored.options.requireIntegerTrips === "boolean") {
          options.requireIntegerTrips = restored.options.requireIntegerTrips;
        }
      }
    }

    // persist state (debounced)
    let persistTimer = null;
    watch(
      [mode, () => inputs.points, () => inputs.trips, () => inputs.fee, () => inputs.maxPoints, () => options.requireIntegerTrips],
      () => {
        if (persistTimer) clearTimeout(persistTimer);
        persistTimer = setTimeout(() => {
          safeWriteState({
            mode: mode.value,
            inputs: {
              maxPoints: inputs.maxPoints,
              points: inputs.points,
              trips: inputs.trips,
              fee: inputs.fee,
            },
            options: {
              requireIntegerTrips: options.requireIntegerTrips,
            },
          });
        }, 150);
      }
    );

    // Telegram init
    if (hasTg) {
      tg.WebApp.ready();
      tg.WebApp.expand();
      const theme = tg.WebApp.themeParams || {};
      if (theme.bg_color) document.documentElement.style.setProperty("--bg", theme.bg_color);
    }

    document.title = APP_NAME;

    // обязательные тест-кейсы из ТЗ — в консоль
    try {
      const results = runSpecTests();
      // eslint-disable-next-line no-console
      console.table(results);
      const failed = results.filter((t) => !t.ok);
      if (failed.length) {
        // eslint-disable-next-line no-console
        console.warn("Some spec tests failed", failed);
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("Spec tests error", e);
    }

    // первичный расчёт
    calculate();

    return {
      title: APP_NAME,
      envLabel,
      modes: MODES,
      mode,
      setMode,
      modeHint,
      inputs,
      options,
      errors,
      show,
      onSubmit,
      reset,
      resultTitle,
      resultMeta,
      resultM,
      thresholdText,
      formulaText,
      explainLines,
      detailsOpen,
      copyText,
      copy,
      canClose: hasTg,
      close,
    };
  },
}).mount("#app");

