import assert from "node:assert/strict";
import test from "node:test";
import { isGatewayBudgetExceeded } from "./gateway-errors.ts";

test("detecta un presupuesto agotado en el error del proveedor", () => {
  const error = {
    statusCode: 402,
    responseBody: JSON.stringify({
      error: { type: "quota_for_entity_exceeded" },
    }),
  };

  assert.equal(isGatewayBudgetExceeded(error), true);
});

test("no confunde un error de créditos con el límite mensual", () => {
  const error = {
    statusCode: 402,
    responseBody: JSON.stringify({ error: { type: "payment_required" } }),
  };

  assert.equal(isGatewayBudgetExceeded(error), false);
});

test("busca errores envueltos en cause", () => {
  const error = {
    cause: {
      statusCode: "402",
      responseBody: "quota_for_entity_exceeded",
    },
  };

  assert.equal(isGatewayBudgetExceeded(error), true);
});
