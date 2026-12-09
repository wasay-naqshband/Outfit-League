import React from "react";
import { Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import {
  EmptyState,
  ErrorState,
  FlatHeader,
  Icon,
  LoadingSkeleton,
  Page,
} from "../src/components/ui";
import { useApp } from "../src/lib/state";
import { useHistory, useJob } from "../src/lib/queries";
import { isTerminal } from "../src/types/tryon";
import type { TryOnJob } from "../src/types/tryon";
import { colors, fonts, shadow } from "../src/theme";

function LookTile({ job }: { job: TryOnJob }) {
  const done = job.status === "completed";
  const look = useJob(done ? job.id : undefined);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        done ? "Open your generated look" : "Open try-on status"
      }
      onPress={() =>
        router.push(
          done
            ? { pathname: "/result", params: { job: job.id } }
            : { pathname: "/generation/[id]", params: { id: job.id } },
        )
      }
      style={{
        width: "47.5%",
        aspectRatio: 3 / 4,
        borderRadius: 22,
        overflow: "hidden",
        backgroundColor: "#F5F1E8",
        alignItems: "center",
        justifyContent: "center",
        ...shadow(0.08),
      }}
    >
      {look.data?.afterUrl ? (
        <Image
          source={{ uri: look.data.afterUrl }}
          cachePolicy="none"
          contentFit="cover"
          contentPosition="top"
          style={{ width: "100%", height: "100%" }}
          accessibilityLabel="Generated try-on look"
        />
      ) : (
        <Icon name="sparkles" size={26} color={colors.text3} />
      )}
      <View
        style={{
          position: "absolute",
          left: 8,
          bottom: 8,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 999,
          backgroundColor: "rgba(255,255,255,0.94)",
        }}
      >
        <Text style={{ fontFamily: fonts.bold, fontSize: 11 }}>
          {new Date(job.created_at).toLocaleDateString()}
          {job.status === "failed"
            ? " · Didn’t finish"
            : !isTerminal(job.status)
              ? " · Making…"
              : ""}
        </Text>
      </View>
    </Pressable>
  );
}

// Every try-on the person has generated; tap one to inspect, save, share or battle it.
export default function YourLibrary() {
  const { session } = useApp();
  const query = useHistory();
  return (
    <Page>
      <FlatHeader title="Your Library" pill="Private" />
      <View style={{ padding: 20 }}>
        {!session ? (
          <EmptyState
            title="Your looks belong to you."
            message="Sign in to see your generated looks."
            action="Sign in"
            onPress={() => router.push("/auth")}
          />
        ) : query.isPending ? (
          <LoadingSkeleton />
        ) : query.isError ? (
          <ErrorState
            message="Your library couldn’t load."
            retry={() => void query.refetch()}
          />
        ) : !query.data?.length ? (
          <EmptyState
            title="Your library is empty"
            message="Generate your first try-on to see it here."
            action="Try on a look"
            onPress={() => router.replace("/(tabs)/try-on")}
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
            {query.data.map((job) => (
              <LookTile key={job.id} job={job} />
            ))}
          </View>
        )}
      </View>
    </Page>
  );
}
