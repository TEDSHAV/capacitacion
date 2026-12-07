import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  resolveEffectiveSession,
  getExecutionDatePassedReason,
} from "../lib/osi-utils.ts";

describe("Effective OSI Session Date Resolution & Assignment Guardrails", () => {
  describe("1. resolveEffectiveSession", () => {
    it("should resolve OSI 3780 shell reschedule (fecha_reagendada overrides old fecha)", () => {
      const res = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          hora_inicio: "08:00:00",
          hora_fin: null,
          fecha_reagendada: "2026-12-08",
          hora_reagendada: "09:30:00",
          reagenda_count: 2,
          fecha_ejecutada: null,
        },
        stepInfo: {
          completed: false,
          step_metadata: { is_rescheduled: false, new_date: null },
        },
      });

      assert.equal(res.fecha, "2026-12-08");
      assert.equal(res.fecha_planificada, "2026-11-24");
      assert.equal(res.fecha_reagendada, "2026-12-08");
      assert.equal(res.hora_inicio, "09:30:00");
      assert.equal(res.is_rescheduled, true);
      assert.equal(res.reagenda_count, 2);
    });

    it("should return fecha = null when rescheduled in shell without confirmed date (Reagenda 1)", () => {
      const res = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          hora_inicio: "08:00:00",
          fecha_reagendada: null,
          reagenda_count: 1,
          fecha_ejecutada: null,
        },
      });

      assert.equal(res.fecha, null);
      assert.equal(res.fecha_planificada, "2026-11-24");
      assert.equal(res.fecha_reagendada, null);
      assert.equal(res.is_rescheduled, true);
    });

    it("should resolve capacitacion_proceso_steps reschedule when new_date is set", () => {
      const res = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          hora_inicio: "08:00:00",
          fecha_reagendada: null,
          reagenda_count: 0,
          fecha_ejecutada: null,
        },
        stepInfo: {
          completed: false,
          step_metadata: { is_rescheduled: true, new_date: "2026-12-15" },
        },
      });

      assert.equal(res.fecha, "2026-12-15");
      assert.equal(res.fecha_planificada, "2026-11-24");
      assert.equal(res.fecha_reagendada, "2026-12-15");
      assert.equal(res.is_rescheduled, true);
    });

    it("should return fecha = null when rescheduled in capacitacion_proceso_steps without new_date", () => {
      const res = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          hora_inicio: "08:00:00",
          fecha_reagendada: null,
          reagenda_count: 0,
          fecha_ejecutada: null,
        },
        stepInfo: {
          completed: false,
          step_metadata: { is_rescheduled: true, new_date: null },
        },
      });

      assert.equal(res.fecha, null);
      assert.equal(res.is_rescheduled, true);
    });

    it("should mark is_rescheduled = false once fecha_ejecutada is recorded", () => {
      const res = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          fecha_reagendada: "2026-12-08",
          reagenda_count: 2,
          fecha_ejecutada: "2026-12-08",
        },
      });

      assert.equal(res.fecha, "2026-12-08");
      assert.equal(res.is_rescheduled, false);
    });

    it("should return original fecha for normal un-rescheduled sessions", () => {
      const res = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          hora_inicio: "08:00:00",
          fecha_reagendada: null,
          reagenda_count: 0,
          fecha_ejecutada: null,
        },
      });

      assert.equal(res.fecha, "2026-11-24");
      assert.equal(res.is_rescheduled, false);
    });
  });

  describe("2. getExecutionDatePassedReason", () => {
    const TODAY = "2026-12-07";

    it("should allow facilitator assignment for OSI 3780 rescheduled to tomorrow", () => {
      const resolved = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          fecha_reagendada: "2026-12-08",
          reagenda_count: 2,
          fecha_ejecutada: null,
        },
      });
      const reason = getExecutionDatePassedReason(
        [{ nro_sesion: 1, fecha: resolved.fecha, is_rescheduled: resolved.is_rescheduled }],
        null,
        "2026-11-24",
        TODAY,
      );
      assert.equal(reason, null);
    });

    it("should allow facilitator assignment when rescheduled without confirmed date (does NOT fall back to old fecha_inicio_real)", () => {
      const resolved = resolveEffectiveSession({
        osiSesion: {
          fecha: "2026-11-24",
          fecha_reagendada: null,
          reagenda_count: 1,
          fecha_ejecutada: null,
        },
      });
      const reason = getExecutionDatePassedReason(
        [{ nro_sesion: 1, fecha: resolved.fecha, is_rescheduled: resolved.is_rescheduled }],
        null,
        "2026-11-24",
        TODAY,
      );
      assert.equal(reason, null);

      const reasonSpecific = getExecutionDatePassedReason(
        [{ nro_sesion: 1, fecha: resolved.fecha, is_rescheduled: resolved.is_rescheduled }],
        1,
        "2026-11-24",
        TODAY,
      );
      assert.equal(reasonSpecific, null);
    });

    it("should block assignment when rescheduled date has also passed", () => {
      const reason = getExecutionDatePassedReason(
        [{ nro_sesion: 1, fecha: "2026-12-01", is_rescheduled: true }],
        null,
        "2026-11-24",
        TODAY,
      );
      assert.equal(
        reason,
        "La fecha de ejecución ya pasó (01/12/2026), por lo que no es posible asignar un facilitador.",
      );
    });

    it("should block assignment when un-rescheduled planned date has passed", () => {
      const reason = getExecutionDatePassedReason(
        [{ nro_sesion: 1, fecha: "2026-11-24", is_rescheduled: false }],
        null,
        "2026-11-24",
        TODAY,
      );
      assert.equal(
        reason,
        "La fecha de ejecución ya pasó (24/11/2026), por lo que no es posible asignar un facilitador.",
      );
    });

    it("should handle multi-session OSI where session 1 passed and session 2 was rescheduled to tomorrow", () => {
      const sessions = [
        { nro_sesion: 1, fecha: "2026-11-24", is_rescheduled: false },
        { nro_sesion: 2, fecha: "2026-12-08", is_rescheduled: true },
      ];
      assert.equal(getExecutionDatePassedReason(sessions, null, "2026-11-24", TODAY), null);
      assert.ok(getExecutionDatePassedReason(sessions, 1, "2026-11-24", TODAY));
      assert.equal(getExecutionDatePassedReason(sessions, 2, "2026-11-24", TODAY), null);
    });
  });
});
