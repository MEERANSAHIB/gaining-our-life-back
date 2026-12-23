package com.gainingourlifeback.app;

import java.util.ArrayList;
import java.util.List;

/**
 * Pure Java helper for the JSON-lines native outbox (P0 §2.3).
 *
 * Intentionally has zero Android imports so it can run directly under JUnit.
 */
public final class OutboxCodec {

    private static final int DEFAULT_MAX_EVENTS = 500;

    private OutboxCodec() {}

    /** Append one serialized JSON event line, capping total stored lines to protect prefs size. */
    public static String appendLine(String existing, String rawEventJson) {
        return appendLine(existing, rawEventJson, DEFAULT_MAX_EVENTS);
    }

    public static String appendLine(String existing, String rawEventJson, int maxEvents) {
        if (rawEventJson == null) return existing == null ? "" : existing;
        String clean = rawEventJson.replace('\n', ' ').replace('\r', ' ').trim();
        if (clean.isEmpty()) return existing == null ? "" : existing;

        List<String> lines = splitLines(existing);
        lines.add(clean);
        int limit = Math.max(1, maxEvents);
        if (lines.size() > limit) {
            lines = new ArrayList<>(lines.subList(lines.size() - limit, lines.size()));
        }
        return joinLines(lines);
    }

    /** Split stored JSON-lines text into non-empty event strings. */
    public static List<String> splitLines(String existing) {
        List<String> out = new ArrayList<>();
        if (existing == null || existing.isEmpty()) return out;
        String[] parts = existing.split("\n");
        for (String part : parts) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) out.add(trimmed);
        }
        return out;
    }

    private static String joinLines(List<String> lines) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < lines.size(); i++) {
            if (i > 0) sb.append('\n');
            sb.append(lines.get(i));
        }
        return sb.toString();
    }
}
