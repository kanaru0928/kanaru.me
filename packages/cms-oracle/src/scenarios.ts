/**
 * Go 実装の handler / service / domain / repository と既存テストから洗い出したシナリオ
 *
 * - スキーマ（cms-schema）に反するリクエストは OpenAPI バリデーターが 400 を返す
 * - スキーマを通過し、Go のドメイン検証（バイト長など）に反するリクエストはハンドラーが 422 を返す
 * - 各シナリオは空のテーブル・バケットから始まる
 */
import { createHash } from "node:crypto";
import type { Scenario, Step, ThumbnailUpload } from "./scenario.ts";

interface ArticleBody {
	title: string;
	contentBody: string;
	source: string;
	status: string;
	tags: string[];
	thumbnailUrl: string;
}

function article(overrides: Partial<ArticleBody> = {}): ArticleBody {
	return {
		title: "テスト記事",
		contentBody: "# 見出し\n\n本文です。\n",
		source: "www.kanaru.me",
		status: "published",
		tags: ["common"],
		thumbnailUrl: "/thumbnails/0123456789abcdef0123456789abcdef.webp",
		...overrides,
	};
}

/** 3 バイトの文字（UTF-8）。Go はバイト長、スキーマは文字数で長さを検証する */
const japaneseCharacter = "あ";

function withoutField(body: ArticleBody, field: keyof ArticleBody): unknown {
	const { [field]: _removed, ...rest } = body;
	return rest;
}

const listAnonymous = (
	name: string,
	query: Record<string, string> = {},
): Step => ({ kind: "list", name, authenticated: false, query });

const listAuthenticated = (
	name: string,
	query: Record<string, string> = {},
): Step => ({ kind: "list", name, authenticated: true, query });

const listScenario: Scenario = {
	id: "list",
	description:
		"一覧の絞り込み（tag / status）、並び順（order）、件数（limit）と、認証あり/なしでの公開範囲",
	steps: [
		listAnonymous("空のテーブルでは空配列を返す"),
		{
			kind: "upsert",
			name: "公開記事 a1 を作成する",
			slug: "a1",
			body: article({ title: "記事1", tags: ["common", "tag-a"] }),
		},
		{
			kind: "upsert",
			name: "公開記事 a2 を作成する",
			slug: "a2",
			body: article({ title: "記事2", tags: ["common", "tag-b"] }),
		},
		{
			kind: "upsert",
			name: "非公開記事 a3 を作成する",
			slug: "a3",
			body: article({ title: "記事3", status: "unpublished" }),
		},
		{
			kind: "upsert",
			name: "公開記事 a4 を作成する",
			slug: "a4",
			body: article({ title: "記事4", tags: ["tag-a"] }),
		},
		listAnonymous("未認証の既定は公開記事を更新日時の降順で返す"),
		listAuthenticated("認証ありでも status を指定しなければ公開記事のみ返す"),
		listAnonymous("order=asc は更新日時の昇順", { order: "asc" }),
		listAnonymous("order=desc は更新日時の降順", { order: "desc" }),
		listAnonymous("limit=1 は先頭 1 件", { limit: "1" }),
		listAnonymous("limit と order を組み合わせる", {
			limit: "2",
			order: "asc",
		}),
		listAnonymous("limit=100（上限）", { limit: "100" }),
		listAnonymous("未認証で status=published を明示する", {
			status: "published",
		}),
		listAuthenticated("認証ありで status=unpublished は非公開記事を返す", {
			status: "unpublished",
		}),
		listAuthenticated("非公開記事をタグで絞り込む", {
			status: "unpublished",
			tag: "common",
		}),
		listAnonymous("タグで絞り込む", { tag: "common" }),
		listAnonymous("別のタグで絞り込む", { tag: "tag-a" }),
		listAnonymous("存在しないタグは空配列", { tag: "missing" }),
		listAnonymous("タグ・order・limit を組み合わせる", {
			tag: "tag-a",
			order: "asc",
			limit: "1",
		}),
		listAnonymous("空のタグは絞り込みなしとして扱う", { tag: "" }),
		{ kind: "setPv", name: "a1 の PV を 42 にする", slug: "a1", pv: 42 },
		listAnonymous("PV は記事ベースから返す"),
		listAnonymous("タグで絞り込んだ一覧でも PV は記事ベースから補完する", {
			tag: "tag-a",
		}),
		{
			kind: "upsert",
			name: "a1 を更新すると更新日時が変わる",
			slug: "a1",
			body: article({ title: "記事1（更新）", tags: ["common", "tag-a"] }),
		},
		listAnonymous("更新した a1 が先頭になる"),
		listAnonymous("タグで絞り込んだ一覧でも更新した a1 が先頭になる", {
			tag: "common",
		}),
	],
};

const listValidationScenario: Scenario = {
	id: "list-validation",
	description: "一覧のクエリのバリデーション（OpenAPI バリデーターによる 400）",
	steps: [
		listAnonymous("limit=0 は下限未満", { limit: "0" }),
		listAnonymous("limit=101 は上限超過", { limit: "101" }),
		listAnonymous("limit=-1", { limit: "-1" }),
		listAnonymous("limit が数値でない", { limit: "abc" }),
		listAuthenticated("認証ありでも limit=0 は 400", { limit: "0" }),
		listAnonymous("status が列挙値以外", { status: "draft" }),
		listAnonymous("order が列挙値以外", { order: "random" }),
	],
};

const readScenario: Scenario = {
	id: "read",
	description: "詳細の取得、存在しない記事の 404、未認証での非公開記事の隠蔽",
	steps: [
		{
			kind: "upsert",
			name: "公開記事を作成する",
			slug: "public-article",
			body: article({ title: "公開記事" }),
		},
		{
			kind: "upsert",
			name: "非公開記事を作成する",
			slug: "private-article",
			body: article({
				title: "非公開記事",
				status: "unpublished",
				contentBody: "非公開の本文",
			}),
		},
		{
			kind: "upsert",
			name: "日本語の slug の記事を作成する",
			slug: "日本語の記事",
			body: article({ title: "日本語 slug" }),
		},
		{
			kind: "read",
			name: "未認証で公開記事を取得する",
			authenticated: false,
			slug: "public-article",
		},
		{
			kind: "read",
			name: "認証ありで公開記事を取得する",
			authenticated: true,
			slug: "public-article",
		},
		{
			kind: "read",
			name: "未認証で非公開記事を取得すると存在しない場合と同じ 404",
			authenticated: false,
			slug: "private-article",
		},
		{
			kind: "read",
			name: "認証ありで非公開記事を取得する",
			authenticated: true,
			slug: "private-article",
		},
		{
			kind: "read",
			name: "未認証で存在しない記事は 404",
			authenticated: false,
			slug: "missing-article",
		},
		{
			kind: "read",
			name: "認証ありで存在しない記事は 404",
			authenticated: true,
			slug: "missing-article",
		},
		{
			kind: "read",
			name: "日本語の slug の記事を取得する",
			authenticated: false,
			slug: "日本語の記事",
		},
		{
			kind: "read",
			name: "slug が 100 バイトちょうどで存在しない場合は 404",
			authenticated: false,
			slug: "a".repeat(100),
		},
		{
			kind: "read",
			name: "未認証で slug が 100 バイトを超えると 422",
			authenticated: false,
			slug: "a".repeat(101),
		},
		{
			kind: "read",
			name: "認証ありで slug が 100 バイトを超えると 422",
			authenticated: true,
			slug: "a".repeat(101),
		},
		{
			kind: "read",
			name: "slug の文字数ではなくバイト数で検証する（34 文字 = 102 バイト）",
			authenticated: false,
			slug: japaneseCharacter.repeat(34),
		},
	],
};

const upsertScenario: Scenario = {
	id: "upsert",
	description:
		"作成と更新、作成日時・PV の保持、本文とメタデータの保存形、タグアイテムの追加・削除",
	steps: [
		{
			kind: "upsert",
			name: "存在しない記事は作成して 201",
			slug: "article",
			body: article({
				title: "最初のタイトル",
				contentBody: "# 最初の本文\n\n日本語を含む Markdown\n",
				tags: ["keep", "remove"],
				thumbnailUrl: "/thumbnails/first.webp",
			}),
		},
		{
			kind: "read",
			name: "作成した記事を取得する",
			authenticated: true,
			slug: "article",
		},
		{ kind: "setPv", name: "PV を 7 にする", slug: "article", pv: 7 },
		{
			kind: "upsert",
			name: "存在する記事は全体を更新して 200（作成日時と PV は保持する）",
			slug: "article",
			body: article({
				title: "更新後のタイトル",
				contentBody: "# 更新後の本文\n",
				source: "zenn.dev",
				status: "unpublished",
				tags: ["keep", "add"],
				thumbnailUrl: "/thumbnails/second.webp",
			}),
		},
		{
			kind: "read",
			name: "更新後の記事を取得する",
			authenticated: true,
			slug: "article",
		},
		listAuthenticated("追加したタグのアイテムは作成日時を新しく持つ", {
			status: "unpublished",
			tag: "add",
		}),
		listAuthenticated("残したタグのアイテムは作成日時を保持する", {
			status: "unpublished",
			tag: "keep",
		}),
		listAuthenticated("削除したタグでは見つからない", {
			status: "unpublished",
			tag: "remove",
		}),
		listAnonymous("非公開にした記事は公開一覧に出ない"),
		{
			kind: "upsert",
			name: "同じ本文で更新すると本文のオブジェクトは増えない",
			slug: "article",
			body: article({
				title: "更新後のタイトル",
				contentBody: "# 更新後の本文\n",
				source: "zenn.dev",
				status: "published",
				tags: ["keep", "add"],
				thumbnailUrl: "/thumbnails/second.webp",
			}),
		},
		{
			kind: "upsert",
			name: "以前の本文に戻すと既存のオブジェクトを参照する",
			slug: "article",
			body: article({
				title: "更新後のタイトル",
				contentBody: "# 最初の本文\n\n日本語を含む Markdown\n",
				source: "zenn.dev",
				status: "published",
				tags: ["keep", "add"],
				thumbnailUrl: "/thumbnails/second.webp",
			}),
		},
		{
			kind: "read",
			name: "以前の本文が返る",
			authenticated: false,
			slug: "article",
		},
		{
			kind: "upsert",
			name: "タグを全て入れ替える",
			slug: "article",
			body: article({ tags: ["x", "y", "z"] }),
		},
		{
			kind: "upsert",
			name: "日本語の slug・タグで作成する",
			slug: "日本語の記事",
			body: article({ tags: ["日本語タグ"] }),
		},
		listAnonymous("日本語のタグで絞り込む", { tag: "日本語タグ" }),
	],
};

const upsertBoundaryScenario: Scenario = {
	id: "upsert-boundary",
	description:
		"作成できる入力の上限（Go はバイト長、スキーマは文字数で検証する）",
	steps: [
		{
			kind: "upsert",
			name: "slug 100 バイト",
			slug: "s".repeat(100),
			body: article(),
		},
		{
			kind: "upsert",
			name: "title 200 バイト",
			slug: "title-200",
			body: article({ title: "t".repeat(200) }),
		},
		{
			kind: "upsert",
			name: "title 66 文字（198 バイト）",
			slug: "title-japanese",
			body: article({ title: japaneseCharacter.repeat(66) }),
		},
		{
			kind: "upsert",
			name: "source 100 バイト",
			slug: "source-100",
			body: article({ source: "s".repeat(100) }),
		},
		{
			kind: "upsert",
			name: "タグ 20 個、各 50 バイト",
			slug: "tags-20",
			body: article({
				tags: Array.from(
					{ length: 20 },
					(_, index) => `${String(index).padStart(2, "0")}${"t".repeat(48)}`,
				),
			}),
		},
		{
			kind: "upsert",
			name: "thumbnailUrl 2000 バイト",
			slug: "thumbnail-2000",
			body: article({ thumbnailUrl: `/${"u".repeat(1999)}` }),
		},
		{
			kind: "upsert",
			name: "本文 100000 バイト",
			slug: "content-100000",
			body: article({ contentBody: "c".repeat(100000) }),
		},
		{
			kind: "read",
			name: "本文 100000 バイトの記事を取得する",
			authenticated: true,
			slug: "content-100000",
		},
		{
			kind: "upsert",
			name: "タグ 20 個から別のタグ 20 個に入れ替える",
			slug: "tags-20",
			body: article({
				tags: Array.from(
					{ length: 20 },
					(_, index) => `new-${String(index).padStart(2, "0")}`,
				),
			}),
		},
	],
};

const upsertValidationScenario: Scenario = {
	id: "upsert-validation",
	description:
		"upsert のバリデーション。スキーマ違反は 400、Go のドメイン検証違反は 422 で、いずれも書き込まない",
	steps: [
		{
			kind: "upsert",
			name: "既存の記事を作成しておく",
			slug: "existing",
			body: article(),
		},
		// OpenAPI バリデーターによる 400
		{
			kind: "upsert",
			name: "title がない",
			slug: "invalid",
			body: withoutField(article(), "title"),
		},
		{
			kind: "upsert",
			name: "title が空",
			slug: "invalid",
			body: article({ title: "" }),
		},
		{
			kind: "upsert",
			name: "title が 201 文字",
			slug: "invalid",
			body: article({ title: "t".repeat(201) }),
		},
		{
			kind: "upsert",
			name: "contentBody が空",
			slug: "invalid",
			body: article({ contentBody: "" }),
		},
		{
			kind: "upsert",
			name: "source が 101 文字",
			slug: "invalid",
			body: article({ source: "s".repeat(101) }),
		},
		{
			kind: "upsert",
			name: "status が列挙値以外",
			slug: "invalid",
			body: article({ status: "draft" }),
		},
		{
			kind: "upsert",
			name: "tags が空配列",
			slug: "invalid",
			body: article({ tags: [] }),
		},
		{
			kind: "upsert",
			name: "tags が配列でない",
			slug: "invalid",
			body: { ...article(), tags: "common" },
		},
		{
			kind: "upsert",
			name: "thumbnailUrl が空",
			slug: "invalid",
			body: article({ thumbnailUrl: "" }),
		},
		{
			kind: "upsert",
			name: "thumbnailUrl が 2001 文字",
			slug: "invalid",
			body: article({ thumbnailUrl: "u".repeat(2001) }),
		},
		{ kind: "upsert", name: "本文が空オブジェクト", slug: "invalid", body: {} },
		{
			kind: "upsert",
			name: "既存の記事にスキーマ違反の更新をしても変わらない",
			slug: "existing",
			body: article({ title: "" }),
		},
		// Go のドメイン検証による 422
		{
			kind: "upsert",
			name: "slug が 101 バイト",
			slug: "s".repeat(101),
			body: article(),
		},
		{
			kind: "upsert",
			name: "title が 67 文字（201 バイト）",
			slug: "invalid",
			body: article({ title: japaneseCharacter.repeat(67) }),
		},
		{
			kind: "upsert",
			name: "source が 34 文字（102 バイト）",
			slug: "invalid",
			body: article({ source: japaneseCharacter.repeat(34) }),
		},
		{
			kind: "upsert",
			name: "タグが 21 個",
			slug: "invalid",
			body: article({
				tags: Array.from({ length: 21 }, (_, index) => `tag-${index}`),
			}),
		},
		{
			kind: "upsert",
			name: "3 番目のタグが空",
			slug: "invalid",
			body: article({ tags: ["a", "b", ""] }),
		},
		{
			kind: "upsert",
			name: "タグが 51 バイト",
			slug: "invalid",
			body: article({ tags: ["t".repeat(51)] }),
		},
		{
			kind: "upsert",
			name: "thumbnailUrl が 667 文字（2001 バイト）",
			slug: "invalid",
			body: article({ thumbnailUrl: japaneseCharacter.repeat(667) }),
		},
		{
			kind: "upsert",
			name: "本文が 100001 バイト",
			slug: "invalid",
			body: article({ contentBody: "c".repeat(100001) }),
		},
		{
			kind: "upsert",
			name: "本文が 33334 文字（100002 バイト）",
			slug: "invalid",
			body: article({ contentBody: japaneseCharacter.repeat(33334) }),
		},
		{
			kind: "upsert",
			name: "本文と slug が両方不正な場合は本文のエラーを返す",
			slug: "s".repeat(101),
			body: article({ contentBody: "c".repeat(100001) }),
		},
		{
			kind: "upsert",
			name: "slug とタグが両方不正な場合は slug のエラーを返す",
			slug: "s".repeat(101),
			body: article({ tags: [""] }),
		},
		{
			kind: "upsert",
			name: "title と source が両方不正な場合は title のエラーを返す",
			slug: "invalid",
			body: article({
				title: japaneseCharacter.repeat(67),
				source: japaneseCharacter.repeat(34),
			}),
		},
		{
			kind: "upsert",
			name: "既存の記事に 422 となる更新をしても変わらない",
			slug: "existing",
			body: article({ tags: [""] }),
		},
	],
};

const deleteScenario: Scenario = {
	id: "delete",
	description:
		"削除（本文の全バージョンとタグアイテムを含む）、存在しない記事の 404",
	steps: [
		{ kind: "delete", name: "存在しない記事は 404", slug: "missing" },
		{
			kind: "delete",
			name: "slug が 101 バイトは 422",
			slug: "s".repeat(101),
		},
		{
			kind: "upsert",
			name: "削除する記事を作成する",
			slug: "target",
			body: article({ tags: ["common", "only-target"] }),
		},
		{
			kind: "upsert",
			name: "本文を変えて更新し、本文のオブジェクトを 2 つにする",
			slug: "target",
			body: article({
				tags: ["common", "only-target"],
				contentBody: "更新後の本文",
			}),
		},
		{
			kind: "upsert",
			name: "残す記事を作成する",
			slug: "target-other",
			body: article({ tags: ["common"] }),
		},
		{ kind: "delete", name: "記事を削除して 200", slug: "target" },
		{
			kind: "read",
			name: "削除した記事は 404",
			authenticated: true,
			slug: "target",
		},
		{ kind: "delete", name: "削除済みの記事は 404", slug: "target" },
		listAnonymous("一覧には残した記事のみ出る"),
		listAnonymous("削除した記事のタグでは見つからない", { tag: "only-target" }),
		listAnonymous("共通のタグでは残した記事のみ出る", { tag: "common" }),
	],
};

// 擬似的な画像データ。md5 はアップロードする本文から計算する
const thumbnailImage = "RIFF0000WEBPVP8 oracle-thumbnail";
const thumbnailMd5 = createHash("md5").update(thumbnailImage).digest();
const thumbnailMd5Hex = thumbnailMd5.toString("hex");
const thumbnailMd5Base64 = thumbnailMd5.toString("base64");

const thumbnailUploads: ThumbnailUpload[] = [
	{
		name: "Content-Type が異なると拒否される",
		body: thumbnailImage,
		headers: { "Content-Type": "image/png", "Content-MD5": thumbnailMd5Base64 },
	},
	{
		name: "Content-MD5 がないと拒否される",
		body: thumbnailImage,
		headers: { "Content-Type": "image/webp" },
	},
	{
		name: "本文が Content-MD5 と一致しないと拒否される",
		body: `${thumbnailImage}-modified`,
		headers: {
			"Content-Type": "image/webp",
			"Content-MD5": thumbnailMd5Base64,
		},
	},
	{
		name: "署名どおりのヘッダーと本文でアップロードできる",
		body: thumbnailImage,
		headers: {
			"Content-Type": "image/webp",
			"Content-MD5": thumbnailMd5Base64,
		},
	},
];

const thumbnailScenario: Scenario = {
	id: "thumbnail",
	description:
		"サムネイルのアップロード URL の発行と、その URL への実際のアップロード、バリデーション",
	steps: [
		{
			kind: "thumbnailUploadUrl",
			name: "アップロード URL を発行してアップロードする",
			body: { contentType: "image/webp", md5: thumbnailMd5Hex },
			uploads: thumbnailUploads,
		},
		{
			kind: "thumbnailUploadUrl",
			name: "同じ md5 では同じキーの URL を発行する",
			body: { contentType: "image/webp", md5: thumbnailMd5Hex },
		},
		{
			kind: "thumbnailUploadUrl",
			name: "許可していない Content-Type は 400",
			body: { contentType: "image/png", md5: thumbnailMd5Hex },
		},
		{
			kind: "thumbnailUploadUrl",
			name: "md5 が大文字は 400",
			body: { contentType: "image/webp", md5: thumbnailMd5Hex.toUpperCase() },
		},
		{
			kind: "thumbnailUploadUrl",
			name: "md5 が 31 文字は 400",
			body: { contentType: "image/webp", md5: thumbnailMd5Hex.slice(1) },
		},
		{
			kind: "thumbnailUploadUrl",
			name: "md5 が 16 進数でないと 400",
			body: { contentType: "image/webp", md5: "g".repeat(32) },
		},
		{
			kind: "thumbnailUploadUrl",
			name: "md5 がないと 400",
			body: { contentType: "image/webp" },
		},
		{
			kind: "thumbnailUploadUrl",
			name: "contentType がないと 400",
			body: { md5: thumbnailMd5Hex },
		},
	],
};

export const scenarios: Scenario[] = [
	listScenario,
	listValidationScenario,
	readScenario,
	upsertScenario,
	upsertBoundaryScenario,
	upsertValidationScenario,
	deleteScenario,
	thumbnailScenario,
];
