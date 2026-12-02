/**
 * シナリオをターゲットに対して実行し、各ステップの応答と状態を記録する
 */
import { createHash } from "node:crypto";
import type { OracleEnvironment } from "./environment.ts";
import {
	type Infra,
	type InfraState,
	resetInfra,
	setArticlePv,
	snapshotInfra,
} from "./infra.ts";
import {
	normalizePresignedUrl,
	sortTags,
	tokenizeTimestamps,
} from "./normalize.ts";
import type { Scenario, Step } from "./scenario.ts";
import type { Target, TargetResponse } from "./target.ts";

export interface StepRecord {
	name: string;
	operation: Step["kind"];
	/** 認証ありで呼んだかどうか（setPv はターゲットを介さないため null） */
	authenticated: boolean | null;
	request: Record<string, unknown>;
	response: TargetResponse | null;
	/** サムネイルの事前署名 URL へ実際にアップロードした結果 */
	uploads?: { name: string; status: number }[];
	/** ステップ後の状態。直前のステップ（最初のステップでは初期化直後）から変わらない場合は "unchanged" */
	state: InfraState | "unchanged";
}

export interface ScenarioRecord {
	id: string;
	description: string;
	steps: StepRecord[];
}

function sleep(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * 日時は秒精度で記録されるため、書き込みごとに秒をずらして日時の順序と同一性を決定的にする
 */
async function waitForNextSecond(lastWriteAt: number): Promise<void> {
	const nextSecond = (Math.floor(lastWriteAt / 1000) + 1) * 1000;
	const remaining = nextSecond - Date.now();
	if (remaining > 0) {
		await sleep(remaining + 20);
	}
}

const maxRecordedStringLength = 1000;

/** ゴールデンを読みやすく保つため、長い文字列は長さとハッシュに置き換えて記録する */
function summarizeLongStrings(value: unknown): unknown {
	if (typeof value === "string" && value.length > maxRecordedStringLength) {
		const sha256 = createHash("sha256").update(value).digest("hex");
		return `<string length=${value.length} bytes=${Buffer.byteLength(value)} sha256=${sha256}>`;
	}
	if (Array.isArray(value)) {
		return value.map(summarizeLongStrings);
	}
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [
				key,
				summarizeLongStrings(item),
			]),
		);
	}
	return value;
}

async function upload(
	uploadUrl: string,
	body: string,
	headers: Record<string, string>,
): Promise<number> {
	const response = await fetch(uploadUrl, {
		method: "PUT",
		headers,
		body: Buffer.from(body, "utf8"),
	});
	await response.arrayBuffer();
	return response.status;
}

function normalizeResponse(
	response: TargetResponse,
	env: OracleEnvironment,
): TargetResponse {
	let body = sortTags(response.body);
	if (
		body !== null &&
		typeof body === "object" &&
		"uploadUrl" in body &&
		typeof body.uploadUrl === "string"
	) {
		body = { ...body, uploadUrl: normalizePresignedUrl(body.uploadUrl, env) };
	}
	return { ...response, body };
}

export async function runScenario(
	target: Target,
	infra: Infra,
	scenario: Scenario,
): Promise<ScenarioRecord> {
	await resetInfra(infra);
	let previousState = JSON.stringify(await snapshotInfra(infra));
	let lastWriteAt = 0;
	const steps: StepRecord[] = [];

	for (const step of scenario.steps) {
		let authenticated: boolean | null = true;
		let request: Record<string, unknown>;
		let response: TargetResponse | null = null;
		let uploads: StepRecord["uploads"];

		switch (step.kind) {
			case "list":
				authenticated = step.authenticated;
				request = { query: step.query };
				response = await target.listArticles({
					authenticated: step.authenticated,
					query: step.query,
				});
				break;
			case "read":
				authenticated = step.authenticated;
				request = { slug: step.slug };
				response = await target.readArticle({
					authenticated: step.authenticated,
					slug: step.slug,
				});
				break;
			case "upsert":
				request = { slug: step.slug, body: step.body };
				await waitForNextSecond(lastWriteAt);
				response = await target.upsertArticle({
					slug: step.slug,
					body: step.body,
				});
				if (response.status < 300) {
					lastWriteAt = Date.now();
				}
				break;
			case "delete":
				request = { slug: step.slug };
				response = await target.deleteArticle({ slug: step.slug });
				break;
			case "thumbnailUploadUrl": {
				request = { body: step.body };
				response = await target.createThumbnailUploadUrl({ body: step.body });
				const body = response.body as { uploadUrl?: unknown } | null;
				if (step.uploads !== undefined) {
					if (response.status !== 200 || typeof body?.uploadUrl !== "string") {
						throw new Error(`${step.name}: upload url was not issued`);
					}
					uploads = [];
					for (const attempt of step.uploads) {
						uploads.push({
							name: attempt.name,
							status: await upload(
								body.uploadUrl,
								attempt.body,
								attempt.headers,
							),
						});
					}
				}
				break;
			}
			case "setPv":
				authenticated = null;
				request = { slug: step.slug, pv: step.pv };
				await setArticlePv(infra, step.slug, step.pv);
				break;
		}

		const state = await snapshotInfra(infra);
		const serializedState = JSON.stringify(state);
		steps.push(
			summarizeLongStrings({
				name: step.name,
				operation: step.kind,
				authenticated,
				request,
				response:
					response === null ? null : normalizeResponse(response, infra.env),
				...(uploads === undefined ? {} : { uploads }),
				state: serializedState === previousState ? "unchanged" : state,
			}) as StepRecord,
		);
		previousState = serializedState;
	}

	return tokenizeTimestamps({
		id: scenario.id,
		description: scenario.description,
		steps,
	});
}
