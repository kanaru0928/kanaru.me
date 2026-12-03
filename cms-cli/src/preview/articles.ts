/**
 * プレビューする記事ファイルの一覧とメタデータ
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { parseMarkdown } from "../lib/markdown/parser.js";

export const ARTICLE_EXTENSIONS = [".md", ".mdx"];

/** 一覧と詳細で使う記事のメタデータ（frontmatter の解釈は post コマンドと揃える） */
export interface PreviewArticleMeta {
	/** 記事ディレクトリからの相対パス */
	file: string;
	slug: string;
	title: string;
	tags: string[];
	createdAt: string;
	updatedAt: string;
}

export function isArticleFile(file: string, articlesDir: string): boolean {
	return (
		ARTICLE_EXTENSIONS.includes(path.extname(file)) &&
		path.dirname(file) === articlesDir
	);
}

/** 記事ディレクトリ直下の .md / .mdx をファイル名順に返す（ディレクトリが無ければ空） */
export async function listArticleFiles(articlesDir: string): Promise<string[]> {
	const entries = await readdir(articlesDir, { withFileTypes: true }).catch(
		(error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return [];
			throw error;
		},
	);
	return entries
		.filter(
			(entry) =>
				entry.isFile() && ARTICLE_EXTENSIONS.includes(path.extname(entry.name)),
		)
		.map((entry) => path.join(articlesDir, entry.name))
		.sort();
}

/**
 * ファイルの内容からメタデータを作る
 *
 * - slug: frontmatter > ファイル名（post コマンドと同じ）
 * - title: frontmatter > slug
 * - 作成日: frontmatter の createdAt > ファイルの更新日時、更新日: ファイルの更新日時
 */
export async function readArticleMeta(
	filePath: string,
	content: string,
	articlesDir: string,
): Promise<PreviewArticleMeta> {
	const { frontmatter } = parseMarkdown(content);
	const { mtime } = await stat(filePath);
	const updatedAt = mtime.toISOString();
	const slug =
		frontmatter.slug || path.basename(filePath, path.extname(filePath));

	return {
		file: path.relative(articlesDir, filePath),
		slug,
		title: frontmatter.title || slug,
		tags: frontmatter.tags ?? [],
		createdAt: isValidDate(frontmatter.createdAt)
			? frontmatter.createdAt
			: updatedAt,
		updatedAt,
	};
}

function isValidDate(value: unknown): value is string {
	return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
