/**
 * ターゲット（CMS_ORACLE_TARGET、既定は ts）に対して全シナリオを実行し、Go 実装で記録したゴールデンと比較する
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toComparable } from "./compare.ts";
import { oracleEnvironment } from "./environment.ts";
import { readGolden } from "./golden.ts";
import { createInfra, setupInfra } from "./infra.ts";
import { runScenario } from "./runner.ts";
import { scenarios } from "./scenarios.ts";
import type { Target } from "./target.ts";
import { resolveTargetFactory } from "./targets.ts";

const infra = createInfra(oracleEnvironment);
const { name, factory } = resolveTargetFactory();
let target: Target | undefined;

beforeAll(async () => {
	await setupInfra(infra);
	target = await factory(oracleEnvironment);
});

afterAll(async () => {
	await target?.close();
});

describe(`cms oracle (${name})`, () => {
	for (const scenario of scenarios) {
		it(`${scenario.id}: ${scenario.description}`, async () => {
			if (target === undefined) {
				throw new Error("target is not started");
			}
			const golden = await readGolden(scenario.id);
			const actual = await runScenario(target, infra, scenario);
			expect(toComparable(actual)).toEqual(toComparable(golden));
		});
	}
});
