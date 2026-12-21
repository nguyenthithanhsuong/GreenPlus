import AiRecipes from "../../../../frontend/ai/AiRecipes";

type PageProps = {
  searchParams?: Promise<{ ingredient?: string }>;
};

export default async function Page({ searchParams }: PageProps) {
  const resolved = searchParams ? await searchParams : undefined;
  const initialIngredient =
    typeof resolved?.ingredient === "string" ? resolved.ingredient.trim() : "";
  return <AiRecipes initialIngredient={initialIngredient} />;
}
