/**
 * ゴールデンファイル（Go 実装に対して記録したもの）の読み込み
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { ScenarioRecord } from "./runner.ts";

const goldenDirectory = new URL("../golden/", import.meta.url);

function goldenPath(scenarioId: string): string {
	return fileURLToPath(new URL(`${scenarioId}.json`, goldenDirectory));
}

export async function readGolden(scenarioId: string): Promise<ScenarioRecord> {
	return JSON.parse(
		await readFile(goldenPath(scenarioId), "utf8"),
	) as ScenarioRecord;
}
