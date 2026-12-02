import type { ReactNode } from "react";

type ProficiencyContent = {
  level: number;
  description: string;
  bgColor: string;
};

export const proficiencyMap = {
  beginner: {
    level: 1,
    description: "基礎的な知識がある",
    bgColor: "bg-error",
  } as const,
  // 小規模な開発での使用経験がある
  intermediate: {
    level: 2,
    description: "小規模な開発での使用経験がある",
    bgColor: "bg-secondary",
  } as const,
  // ドキュメントを参照しながら実務で活用できる
  proficient: {
    level: 3,
    description: "ドキュメントを参照しながら実務で活用できる",
    bgColor: "bg-warning",
  } as const,
  // 実務で自在に使いこなせる
  advanced: {
    level: 4,
    description: "実務で自在に使いこなせる",
    bgColor: "bg-accent",
  } as const,
  // 2年以上継続して使用し、技術選定・設計を主導した経験がある
  expert: {
    level: 5,
    description: "継続して使用し、技術選定・設計を主導した経験がある",
    bgColor: "bg-primary",
  } as const,
} satisfies Record<string, ProficiencyContent>;

export type Proficiency = keyof typeof proficiencyMap;

export type Skill = {
  name: string;
  tags: string[];
  proficiency: Proficiency;
  description?: string;
  Icon: ReactNode;
};
