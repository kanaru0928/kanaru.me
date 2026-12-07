/**
 * ゴールデンファイルの読み書き
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { ScenarioRecord } from "./runner.ts";

const goldenDirectory = new URL("../golden/", import.meta.url);

function goldenPath(scenarioId: string): string {
	return fileURLToPath(new URL(`${scenarioId}.json`, goldenDirectory));
}

export async function writeGolden(record: ScenarioRecord): Promise<string> {
	const path = goldenPath(record.id);
	await writeFile(path, `${JSON.stringify(record, null, "\t")}\n`);
	return path;
}

export async function readGolden(scenarioId: string): Promise<ScenarioRecord> {
	return JSON.parse(
		await readFile(goldenPath(scenarioId), "utf8"),
	) as ScenarioRecord;
}
