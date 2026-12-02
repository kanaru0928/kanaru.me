/**
 * ゴールデンとの比較ポリシー。記録と実行結果の両方をこの関数で比較用の形に変換してから比較する
 */
import type { ScenarioRecord, StepRecord } from "./runner.ts";

/** 値を型だけの形にする（文字列・数値などの中身を捨てる） */
function shapeOf(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map(shapeOf);
	}
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [key, shapeOf(item)]),
		);
	}
	return `<${value === null ? "null" : typeof value}>`;
}

function comparableStep(step: StepRecord): Record<string, unknown> {
	const comparable: Record<string, unknown> = {
		name: step.name,
		operation: step.operation,
		authenticated: step.authenticated,
		state: step.state,
	};
	if (step.response !== null) {
		comparable.response = {
			status: step.response.status,
			// 400 は Go では OpenAPI バリデーター（kin-openapi）のメッセージを返すため、本文は形のみ比較する
			body:
				step.response.status === 400
					? shapeOf(step.response.body)
					: step.response.body,
			// 未認証の読み取りの Cache-Control は新設計で変わるため比較しない
			...(step.authenticated === true
				? { cacheControl: step.response.cacheControl }
				: {}),
		};
	}
	if (step.uploads !== undefined) {
		comparable.uploads = step.uploads;
	}
	return comparable;
}

export function toComparable(record: ScenarioRecord): Record<string, unknown> {
	return {
		id: record.id,
		steps: record.steps.map(comparableStep),
	};
}
