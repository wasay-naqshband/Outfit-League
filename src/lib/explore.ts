import { supabase } from "./supabase";
import type { Outfit, art } from "../data";
import { Image, Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { preparePhoto } from "./photos";
import { analytics } from "./analytics";

export const garments = {
  navy: require("../../assets/garments/navy.jpg"),
  cream: require("../../assets/garments/cream.jpg"),
  rust: require("../../assets/garments/rust.jpg"),
  green: require("../../assets/garments/green.jpg"),
  ivory: require("../../assets/garments/ivory.jpg"),
};
export type ExploreOutfit = {
  id: string;
  name: string;
  style: string;
  category: string;
  description: string;
  brand: string;
  tags: string;
  image: keyof typeof art;
  garment: keyof typeof garments | null;
  palette: Outfit["palette"];
  source_label: string;
  source_url: string | null;
  photo_url: string | null;
  price_label: string;
  rank: number;
  // Shade of a grey studio backdrop (222-251); null or absent: leave as is.
  photo_white?: number | null;
};
export function cardOutfit(item: ExploreOutfit): Outfit {
  return {
    ...item,
    category: item.style,
    source: item.brand || "Sample collection",
    photo: item.photo_url,
  };
}
export const EXPLORE_PAGE_SIZE = 40;
export type PriceFilter = {
  sort: "" | "asc" | "desc";
  min: number | null;
  max: number | null; // exclusive
};
export const ANY_PRICE: PriceFilter = { sort: "", min: null, max: null };

// `after` is the last rank seen, or with a price sort the number of items loaded.
export async function explorePage(
  search: string,
  style: string,
  after = -1,
  price: PriceFilter = ANY_PRICE,
): Promise<ExploreOutfit[]> {
  if (!supabase)
    throw new Error("Explore needs a connection. Please try again.");
  const { data, error } = await supabase.rpc("explore_page", {
    search_text: search.trim().slice(0, 100),
    style_filter: style === "Trending" ? "" : style,
    after_rank: price.sort ? -1 : after,
    page_size: EXPLORE_PAGE_SIZE,
    // Only sent when used, so the plain feed also works on the older database function.
    ...(price.sort && {
      price_sort: price.sort,
      page_offset: Math.max(after, 0),
    }),
    ...(price.min != null && { min_price: price.min }),
    ...(price.max != null && { max_price: price.max }),
  });
  if (error) throw new Error("Explore couldn’t load. Please try again.");
  return data;
}
export async function exploreItem(id: string): Promise<ExploreOutfit> {
  if (!supabase) throw new Error("Explore is unavailable.");
  const { data, error } = await supabase
    .from("explore_outfits")
    .select("*")
    .eq("id", id)
    .single();
  if (error) throw new Error("This outfit is unavailable.");
  return data;
}
export async function exploreSaveState(id: string): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("library_items")
    .select("id")
    .eq("explore_id", id)
    .maybeSingle();
  if (error) throw new Error("Your saved status couldn’t load.");
  return data?.id ?? null;
}
export async function saveExplore(id: string): Promise<string> {
  if (!supabase) throw new Error("Please sign in to save this outfit.");
  const { data, error } = await supabase.rpc("save_explore", { outfit_id: id });
  if (error)
    throw new Error("This outfit couldn’t be saved. Please try again.");
  analytics.track(
    "inspiration_saved",
    { source: "explore" },
    `inspiration:${data}`,
  );
  return data;
}
export async function sampleGarment(key: keyof typeof garments) {
  if (!(key in garments)) throw new Error("This garment is unavailable.");
  // React Native Web exports image URLs, while native bundles use asset IDs.
  const source = garments[key];
  const asset =
    Platform.OS === "web"
      ? {
          uri: typeof source === "string" ? source : source.uri,
          width: 800,
          height: 800,
        }
      : Image.resolveAssetSource(source);
  return preparePhoto(asset.uri, asset.width, asset.height);
}

// Shopify CDN resizes on request; keep downloads small.
export const sized = (url: string, width: number) => `${url}?width=${width}`;
export async function photoGarment(url: string) {
  if (Platform.OS === "web") return preparePhoto(sized(url, 1200));
  const file = await FileSystem.downloadAsync(
    sized(url, 1200),
    `${FileSystem.cacheDirectory}garment-${Date.now()}.jpg`,
  );
  if (file.status !== 200) throw new Error("This garment photo couldn’t load.");
  return preparePhoto(file.uri);
}

// "Shop similar styles": catalog pieces in the same category, same style first.
// Explore saves read category/style from their Explore row; own clothes use
// their Closet category and first style tag.
export async function similarOutfits(item: {
  explore_id?: string | null;
  category: string;
  style?: string;
}): Promise<ExploreOutfit[]> {
  if (!supabase) throw new Error("Explore is unavailable.");
  let { category } = item;
  let style = item.style ?? "";
  if (item.explore_id) {
    const row = await supabase
      .from("explore_outfits")
      .select("category,style")
      .eq("id", item.explore_id)
      .maybeSingle();
    if (row.data) ({ category, style } = row.data);
  }
  const pick = async (sameStyle: boolean) => {
    let q = supabase!
      .from("explore_outfits")
      .select("*")
      .eq("published", true)
      .neq("id", item.explore_id ?? "")
      .order("rank")
      .limit(20);
    if (category && category !== "Other") q = q.eq("category", category);
    if (sameStyle) q = q.eq("style", style);
    const { data, error } = await q;
    if (error) throw new Error("Similar styles couldn’t load.");
    return data as ExploreOutfit[];
  };
  const first = style ? await pick(true) : [];
  if (first.length >= 6) return first;
  const ids = new Set(first.map((x) => x.id));
  return [...first, ...(await pick(false)).filter((x) => !ids.has(x.id))].slice(
    0,
    20,
  );
}
