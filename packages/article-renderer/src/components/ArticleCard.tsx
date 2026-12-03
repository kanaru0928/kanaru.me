import { formatISO9075 } from "date-fns";
import { ChevronRight, LoaderCircle } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

/**
 * 記事へのリンク。React Router の `NavLink` をそのまま渡せる形にしている
 */
export type ArticleCardLinkComponent = ComponentType<{
	to: string;
	children: (state: { isPending: boolean }) => ReactNode;
}>;

type ArticleCardPropsBase = {
	title: string;
	tags: string[];
	createdAt: string;
	updatedAt: string;
	linkTo: string;
	LinkComponent: ArticleCardLinkComponent;
};

export type ArticleCardProps =
	| (ArticleCardPropsBase & { skeleton?: false })
	| (Partial<ArticleCardPropsBase> & { skeleton: true });

/**
 * 記事一覧のカード
 */
export function ArticleCard({
	skeleton,
	title,
	tags,
	createdAt,
	updatedAt,
	linkTo,
	LinkComponent,
}: ArticleCardProps) {
	const renderButton = ({ isPending }: { isPending: boolean }) => (
		<button
			className="btn btn-primary"
			type="button"
			disabled={isPending || skeleton}
		>
			記事を読む
			{isPending || skeleton ? (
				<LoaderCircle className="animate-spin" />
			) : (
				<ChevronRight />
			)}
		</button>
	);

	return (
		<div className="card card-border bg-base-100 shadow-sm">
			<div className="card-body">
				<div className="flex flex-1 flex-col justify-between gap-4">
					<div>
						<div className="card-title">
							{skeleton ? (
								<div className="skeleton mb-2 h-8 w-3/4"></div>
							) : (
								<h2>{title}</h2>
							)}
						</div>
						<div className="flex flex-wrap gap-2">
							{skeleton ? (
								<>
									<div className="skeleton h-4 w-8"></div>
									<div className="skeleton h-4 w-16"></div>
									<div className="skeleton h-4 w-10"></div>
								</>
							) : (
								tags.map((tag) => (
									<div
										className="badge badge-sm overflow-hidden text-ellipsis whitespace-nowrap"
										key={tag}
									>
										{tag}
									</div>
								))
							)}
						</div>
					</div>
					<div className="flex items-end justify-between">
						<div>
							<div className="text-base-content flex items-center gap-2 text-sm">
								作成日
								{skeleton ? (
									<div className="skeleton h-4 w-18"></div>
								) : (
									<span>
										{formatISO9075(new Date(createdAt), {
											representation: "date",
										})}
									</span>
								)}
							</div>
							<div className="text-base-content flex items-center gap-2 text-sm">
								更新日
								{skeleton ? (
									<div className="skeleton h-4 w-18"></div>
								) : (
									<span>
										{formatISO9075(new Date(updatedAt), {
											representation: "date",
										})}
									</span>
								)}
							</div>
						</div>
						{LinkComponent ? (
							<LinkComponent to={linkTo || "#"}>{renderButton}</LinkComponent>
						) : (
							renderButton({ isPending: false })
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
