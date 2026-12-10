import React, { useEffect, useState } from "react";
import { StylistChat } from "../components/StylistChat";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AppHeader,
  Button,
  CategoryChip,
  DemoNote,
  Heading,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  OutfitCard,
  Page,
} from "../components/ui";
import {
  ANY_PRICE,
  EXPLORE_PAGE_SIZE,
  type PriceFilter,
  explorePage,
  cardOutfit,
  sized,
  type ExploreOutfit,
} from "../lib/explore";
import { colors } from "../theme";
import { useApp } from "../lib/state";
import { styleLabel, useOnboarding } from "../lib/onboarding";

const CHIPS = [
  "Trending",
  "Streetwear",
  "Y2K",
  "Minimal",
  "Casual",
  "Vintage",
  "Athleisure",
  "Formal",
  "Old Money",
  "Oversized / Baggy",
  "Essentials",
  "Gorpcore",
  "Smart Casual",
  "Tops",
  "Shirts",
  "Knitwear",
  "Hoodies",
  "Outerwear",
  "Pants & Denim",
  "Dresses",
  "Skirts",
  "Shorts",
  "Shoes",
  "Accessories",
  "Swimwear",
];

const FRESH = 5 * 60 * 1000;

const SORTS = [
  ["", "Featured"],
  ["asc", "Price: Low to High"],
  ["desc", "Price: High to Low"],
] as const;
const RANGES: [string, number | null, number | null][] = [
  ["All prices", null, null],
  ["Under $50", null, 50],
  ["$50 – $100", 50, 100],
  ["$100 – $200", 100, 200],
  ["$200+", 200, null],
];
const rangeName = (p: PriceFilter) =>
  RANGES.find(([, min, max]) => min === p.min && max === p.max)?.[0];
// "Price", "Low → High", "Under $50" or "Low → High · Under $50".
function priceLabel(p: PriceFilter) {
  const sort = p.sort ? (p.sort === "asc" ? "Low → High" : "High → Low") : "";
  const range = p.min != null || p.max != null ? rangeName(p) : "";
  return [sort, range].filter(Boolean).join(" · ") || "Price";
}

function PriceSheet({
  value,
  onChange,
  onClose,
}: {
  value: PriceFilter | null;
  onChange: (p: PriceFilter) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const p = value ?? ANY_PRICE;
  return (
    <Modal
      visible={!!value}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityLabel="Close"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }}
      />
      <View
        style={{
          backgroundColor: colors.cream,
          borderTopLeftRadius: 32,
          borderTopRightRadius: 32,
          padding: 22,
          paddingBottom: 22 + insets.bottom,
          gap: 14,
        }}
      >
        <Heading size={22}>Sort by price</Heading>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {SORTS.map(([sort, label]) => (
            <CategoryChip
              key={label}
              label={label}
              selected={p.sort === sort}
              onPress={() => onChange({ ...p, sort })}
            />
          ))}
        </View>
        <Heading size={22}>Price range</Heading>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {RANGES.map(([label, min, max]) => (
            <CategoryChip
              key={label}
              label={label}
              selected={p.min === min && p.max === max}
              onPress={() => onChange({ ...p, min, max })}
            />
          ))}
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Reset"
              secondary
              onPress={() => onChange(ANY_PRICE)}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Done" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default function Feed() {
  const { session } = useApp();
  const insets = useSafeAreaInsets();
  const list = React.useRef<FlatList>(null);
  const [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState("Trending"),
    [price, setPrice] = useState(ANY_PRICE),
    [sheet, setSheet] = useState(false);
  // Open on the first picked style Explore has a filter for.
  const picked = useOnboarding()
    .answers.styles.map(styleLabel)
    .find((label) => CHIPS.includes(label));
  const opened = React.useRef(false);
  useEffect(() => {
    if (picked && !opened.current) setSelected(picked);
    opened.current = true;
  }, [picked]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  // Load every tab's first page and first photos ahead of time, so switching
  // tabs reads from memory instead of showing a loading state.
  const client = useQueryClient();
  const userId = session?.user.id;
  useEffect(() => {
    let stopped = false;
    const queue = [...CHIPS];
    const worker = async () => {
      for (let chip = queue.shift(); chip && !stopped; chip = queue.shift()) {
        const key = ["explore", userId, "", chip, ANY_PRICE];
        await client.prefetchInfiniteQuery({
          queryKey: key,
          initialPageParam: -1,
          queryFn: () => explorePage("", chip!),
          staleTime: FRESH,
        });
        const first = client.getQueryData<{ pages: ExploreOutfit[][] }>(key);
        const photos = (first?.pages[0] ?? [])
          .slice(0, 4)
          .flatMap((x) => (x.photo_url ? [sized(x.photo_url, 600)] : []));
        void Image.prefetch(photos, "memory-disk");
      }
    };
    void worker();
    void worker();
    void worker();
    return () => {
      stopped = true;
    };
  }, [client, userId]);
  const feed = useInfiniteQuery({
    queryKey: ["explore", userId, query, selected, price],
    initialPageParam: -1,
    queryFn: ({ pageParam }) => explorePage(query, selected, pageParam, price),
    getNextPageParam: (page, pages) =>
      page.length < EXPLORE_PAGE_SIZE
        ? undefined
        : price.sort
          ? pages.length * EXPLORE_PAGE_SIZE
          : page[page.length - 1]!.rank,
    // Keep the current cards up while a new filter loads, so nothing flashes.
    placeholderData: keepPreviousData,
    staleTime: FRESH,
  });
  const data = feed.data?.pages.flat() ?? [];
  const priced = price !== ANY_PRICE;
  const filtered = !!query || selected !== "Trending" || priced;
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query, selected, price]);
  return (
    <Page scroll={false}>
      <FlatList
        ref={list}
        data={data}
        numColumns={2}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 100,
        }}
        columnWrapperStyle={{ gap: 14, paddingHorizontal: 17 }}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        onEndReachedThreshold={2}
        onEndReached={() => {
          if (
            feed.hasNextPage &&
            !feed.isFetching &&
            !feed.isFetchNextPageError
          )
            void feed.fetchNextPage();
        }}
        ListHeaderComponent={
          <AppHeader
            action={<StylistChat />}
            title="Explore"
            query={search}
            onQuery={setSearch}
            chips={CHIPS}
            selected={selected}
            onSelect={setSelected}
            lead={
              <CategoryChip
                label={priceLabel(price) + " ▾"}
                selected={priced}
                onPress={() => setSheet(true)}
              />
            }
          />
        }
        renderItem={({ item, index }) => (
          <View style={{ flex: 1, maxWidth: "50%", paddingTop: 14 }}>
            <OutfitCard
              outfit={cardOutfit(item)}
              price={item.price_label || "Sample"}
              white={item.photo_white}
              // Style tag sits under the photo, beside the brand, never on it.
              sticker={
                !filtered && index < 2
                  ? index === 0
                    ? "Trending"
                    : "New"
                  : item.style || undefined
              }
            />
          </View>
        )}
        ListEmptyComponent={
          <View style={{ padding: 20 }}>
            {feed.isPending ? (
              <LoadingSkeleton />
            ) : feed.isError ? (
              <ErrorState
                message="Explore couldn’t load."
                retry={() => void feed.refetch()}
              />
            ) : (
              <EmptyState
                title="No fits found."
                message="Try a different name, brand, category or style."
                action="Reset filters"
                onPress={() => {
                  setSearch("");
                  setQuery("");
                  setSelected("Trending");
                  setPrice(ANY_PRICE);
                }}
              />
            )}
          </View>
        }
        ListFooterComponent={
          <View style={{ padding: 20, gap: 14 }}>
            {feed.isFetchingNextPage && (
              <ActivityIndicator accessibilityLabel="Loading more outfits" />
            )}
            {feed.isFetchNextPageError && (
              <ErrorState
                message="More outfits couldn’t load."
                retry={() => void feed.fetchNextPage()}
              />
            )}
            <DemoNote text="Product photos from brand stores · prices and availability may change" />
          </View>
        }
      />
      <PriceSheet
        value={sheet ? price : null}
        // Reset hands back ANY_PRICE itself, so "priced" stays a cheap identity check.
        onChange={(p) =>
          setPrice(p.sort || p.min != null || p.max != null ? p : ANY_PRICE)
        }
        onClose={() => setSheet(false)}
      />
    </Page>
  );
}
