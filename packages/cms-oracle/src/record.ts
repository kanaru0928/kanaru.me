/**
 * ターゲット（既定は Go 実装）に対して全シナリオを実行し、ゴールデンを golden/ に書き出す
 */
import { oracleEnvironment } from "./environment.ts";
import { writeGolden } from "./golden.ts";
import { createInfra, setupInfra } from "./infra.ts";
import { runScenario } from "./runner.ts";
import { scenarios } from "./scenarios.ts";
import { resolveTargetFactory } from "./targets.ts";

const infra = createInfra(oracleEnvironment);
await setupInfra(infra);

const { name, factory } = resolveTargetFactory();
const target = await factory(oracleEnvironment);
try {
	for (const scenario of scenarios) {
		const record = await runScenario(target, infra, scenario);
		const path = await writeGolden(record);
		console.log(
			`[${name}] ${scenario.id}: ${record.steps.length} steps -> ${path}`,
		);
	}
} finally {
	await target.close();
}
