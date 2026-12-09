import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Heading, Icon } from "./ui";
import { useApp } from "../lib/state";
import { callTryOn } from "../lib/tryon-api";
import { friendlyError } from "../types/tryon";
import { colors, fonts, shadow } from "../theme";

type Turn = { role: "user" | "stylist"; text: string; suggestions?: string[] };
const STARTERS = [
  "How do I style baggy cargo pants?",
  "Build a clean streetwear outfit",
  "What colors pair well with earth tones?",
  "Outfit ideas for a date night",
];

// "AI" mark: black disc, yellow letters, a yellow sparkle badge.
function AiEmblem({ size }: { size: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.ink,
        borderWidth: 2,
        borderColor: colors.yellow,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          fontFamily: fonts.bold,
          fontSize: size * 0.4,
          color: colors.yellow,
          letterSpacing: 0.5,
        }}
      >
        AI
      </Text>
      <View
        style={{
          position: "absolute",
          top: -4,
          right: -4,
          width: size * 0.42,
          height: size * 0.42,
          borderRadius: size * 0.21,
          backgroundColor: colors.yellow,
          borderWidth: 1.5,
          borderColor: colors.ink,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="sparkles" size={size * 0.24} color={colors.ink} />
      </View>
    </View>
  );
}

// AI Assistant button for the Explore and Closet headers; opens a
// fashion-only chat. The server declines anything that isn't fashion.
export function StylistChat() {
  const insets = useSafeAreaInsets();
  const { session } = useApp();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<ScrollView>(null);

  async function send(message = text) {
    const ask = message.trim().slice(0, 600);
    if (!ask || busy) return;
    if (!session) {
      setOpen(false);
      return router.push("/auth");
    }
    const next = [...turns, { role: "user" as const, text: ask }];
    setTurns(next);
    setText("");
    setBusy(true);
    setError("");
    try {
      const answer = await callTryOn<{ reply: string; suggestions: string[] }>({
        action: "chat",
        turns: next.map(({ role, text }) => ({ role, text })),
      });
      setTurns([
        ...next,
        {
          role: "stylist",
          text: answer.reply,
          suggestions: answer.suggestions,
        },
      ]);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const chip = (label: string, big = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      disabled={busy}
      onPress={() => void send(label)}
      style={{
        paddingHorizontal: 14,
        paddingVertical: big ? 14 : 8,
        borderRadius: big ? 18 : 999,
        backgroundColor: colors.white,
        borderWidth: 1.5,
        borderColor: "#E6E1D2",
        width: big ? "48%" : undefined,
      }}
    >
      <Text
        style={{
          fontFamily: big ? fonts.bold : fonts.medium,
          fontSize: big ? 14 : 13,
          color: colors.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open your AI personal stylist"
        hitSlop={6}
        onPress={() => setOpen(true)}
      >
        <AiEmblem size={40} />
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          accessibilityLabel="Close"
          onPress={() => setOpen(false)}
          style={{ height: insets.top + 40 }}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{
            flex: 1,
            backgroundColor: colors.cream,
            borderTopLeftRadius: 32,
            borderTopRightRadius: 32,
            ...shadow(0.3),
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              padding: 20,
              paddingBottom: 12,
            }}
          >
            <AiEmblem size={40} />
            <Heading size={22} style={{ flex: 1 }}>
              Your Personal Stylist
            </Heading>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close stylist"
              hitSlop={10}
              onPress={() => setOpen(false)}
            >
              <Icon name="x" size={22} />
            </Pressable>
          </View>
          <ScrollView
            ref={list}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => list.current?.scrollToEnd()}
            contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 12 }}
          >
            {!turns.length ? (
              <>
                <Text
                  style={{
                    fontFamily: fonts.body,
                    fontSize: 15,
                    color: colors.text2,
                  }}
                >
                  I’m your personal AI fashion assistant, trained on fashion
                  data. I help you match fits, coordinate colors, build outfits,
                  and style your wardrobe.
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    rowGap: 10,
                  }}
                >
                  {STARTERS.map((s) => chip(s, true))}
                </View>
                {!session && (
                  <Button
                    title="Sign in to chat"
                    onPress={() => {
                      setOpen(false);
                      router.push("/auth");
                    }}
                  />
                )}
              </>
            ) : (
              turns.map((turn, i) => (
                <View key={i} style={{ gap: 8 }}>
                  <View
                    style={{
                      alignSelf:
                        turn.role === "user" ? "flex-end" : "flex-start",
                      maxWidth: "86%",
                      padding: 12,
                      borderRadius: 18,
                      backgroundColor:
                        turn.role === "user" ? colors.ink : colors.white,
                    }}
                  >
                    <Text
                      selectable
                      style={{
                        fontFamily: fonts.body,
                        fontSize: 15,
                        lineHeight: 21,
                        color: turn.role === "user" ? colors.white : colors.ink,
                      }}
                    >
                      {turn.text}
                    </Text>
                  </View>
                  {i === turns.length - 1 && !!turn.suggestions?.length && (
                    <View
                      style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                    >
                      {turn.suggestions.map((s) => chip(s))}
                    </View>
                  )}
                </View>
              ))
            )}
            {busy && (
              <ActivityIndicator
                accessibilityLabel="Stylist is typing"
                style={{ alignSelf: "flex-start" }}
              />
            )}
            {!!error && (
              <Text style={{ fontFamily: fonts.body, color: "#A3321F" }}>
                {error}
              </Text>
            )}
          </ScrollView>
          {!!session && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                margin: 16,
                marginBottom: Math.max(16, insets.bottom),
                paddingLeft: 16,
                padding: 6,
                borderRadius: 999,
                backgroundColor: colors.white,
                ...shadow(0.06),
              }}
            >
              <TextInput
                accessibilityLabel="Ask your stylist"
                value={text}
                onChangeText={setText}
                maxLength={600}
                placeholder="Ask about outfits, fit, colours…"
                placeholderTextColor={colors.placeholder}
                returnKeyType="send"
                onSubmitEditing={() => void send()}
                style={{
                  flex: 1,
                  minWidth: 0,
                  paddingVertical: 10,
                  fontFamily: fonts.body,
                  fontSize: 15,
                  color: colors.ink,
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                disabled={busy || !text.trim()}
                onPress={() => void send()}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: text.trim() ? colors.ink : colors.inactive,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="send" size={18} color={colors.yellow} />
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
