import React, { useState } from "react";
import { Linking, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  Body,
  Button,
  EmptyState,
  ErrorState,
  FlatHeader,
  LoadingSkeleton,
  OutfitCard,
  Page,
} from "../src/components/ui";
import { cleanSourceUrl, libraryItem, styleTags } from "../src/lib/library";
import { cardOutfit, similarOutfits } from "../src/lib/explore";
import { useApp } from "../src/lib/state";

// Saved piece → Shop similar styles: the exact piece first when its store is
// known, then catalog pieces in the same category (same style first).
export default function ShopSimilar() {
  const { session } = useApp();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [error, setError] = useState("");
  const item = useQuery({
    queryKey: ["library-item", session?.user.id, id],
    queryFn: () => libraryItem(id),
    enabled: !!session && !!id,
  });
  const picks = useQuery({
    queryKey: ["similar", item.data?.id],
    queryFn: () =>
      similarOutfits({
        explore_id: item.data!.explore_id,
        category: item.data!.category,
        style: styleTags(item.data!.tags, true)[0],
      }),
    enabled: !!item.data,
    staleTime: 1000 * 60 * 10,
  });
  const exact = item.data?.source_url && cleanSourceUrl(item.data.source_url);
  const openOutfit = (outfit: string) =>
    router.push({ pathname: "/outfit/[id]", params: { id: outfit } });

  return (
    <Page>
      <FlatHeader title="Similar styles" />
      <View style={{ paddingHorizontal: 20, gap: 16, paddingBottom: 100 }}>
        {!session ? (
          <Button
            title="Sign in to see similar styles"
            onPress={() => router.push("/auth")}
          />
        ) : item.isError ? (
          <ErrorState
            message="This item couldn’t load."
            retry={() => void item.refetch()}
          />
        ) : item.isPending || picks.isPending ? (
          <LoadingSkeleton />
        ) : (
          <>
            {!!exact && (
              <Button
                icon="shopping-bag"
                title="Shop the exact piece"
                onPress={() =>
                  Linking.openURL(exact).catch(() =>
                    setError("This store link couldn’t open. Try again."),
                  )
                }
              />
            )}
            {!!error && <Body style={{ color: "#A3321F" }}>{error}</Body>}
            {picks.isError ? (
              <ErrorState
                message="Similar styles couldn’t load."
                retry={() => void picks.refetch()}
              />
            ) : !picks.data?.length ? (
              <EmptyState
                title="Nothing similar yet."
                message="Explore has plenty more to try on."
                action="Browse Explore"
                onPress={() => router.navigate("/(tabs)")}
              />
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  rowGap: 14,
                }}
              >
                {picks.data.map((outfit) => (
                  <View key={outfit.id} style={{ width: "47%" }}>
                    <OutfitCard
                      outfit={cardOutfit(outfit)}
                      price={outfit.price_label || "Sample"}
                      white={outfit.photo_white}
                      sticker={outfit.style || undefined}
                      onTry={() => openOutfit(outfit.id)}
                    />
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </View>
    </Page>
  );
}
