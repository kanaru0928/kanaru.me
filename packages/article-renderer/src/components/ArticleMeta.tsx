import { formatISO9075 } from "date-fns";

export type ArticleMetaProps = {
	createdAt: string;
	updatedAt: string;
	pv: number;
	tags: string[];
};

/**
 * 記事ページの作成日・更新日・閲覧数・タグ
 */
export function ArticleMeta({
	createdAt,
	updatedAt,
	pv,
	tags,
}: ArticleMetaProps) {
	return (
		<div className="not-prose">
			<p className="text-sm">作成日: {formatISO9075(createdAt)}</p>
			{createdAt !== updatedAt && (
				<p className="text-sm">更新日: {formatISO9075(updatedAt)}</p>
			)}
			<p className="text-sm">{pv} views</p>
			<div className="mt-2 mb-8 flex flex-wrap gap-2">
				{tags.map((tag) => (
					<div
						key={tag}
						className="badge badge-sm lg:badge-md overflow-hidden text-ellipsis whitespace-nowrap"
					>
						{tag}
					</div>
				))}
			</div>
		</div>
	);
}
