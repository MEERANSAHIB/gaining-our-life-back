package com.gainingourlifeback.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.List;
import org.junit.Test;

public class OutboxCodecTest {

    @Test
    public void appendAndSplitRoundTrip() {
        String buf = "";
        buf = OutboxCodec.appendLine(buf, "{\"kind\":\"urge\",\"client_event_id\":\"a\"}");
        buf = OutboxCodec.appendLine(buf, "{\"kind\":\"urge\",\n\"client_event_id\":\"b\"}");

        List<String> lines = OutboxCodec.splitLines(buf);
        assertEquals(2, lines.size());
        assertEquals("{\"kind\":\"urge\",\"client_event_id\":\"a\"}", lines.get(0));
        assertEquals("{\"kind\":\"urge\", \"client_event_id\":\"b\"}", lines.get(1));
    }

    @Test
    public void ignoresBlankLinesAndCapsQueue() {
        String buf = "";
        buf = OutboxCodec.appendLine(buf, "   ", 2);
        assertTrue(OutboxCodec.splitLines(buf).isEmpty());

        buf = OutboxCodec.appendLine(buf, "{\"id\":1}", 2);
        buf = OutboxCodec.appendLine(buf, "{\"id\":2}", 2);
        buf = OutboxCodec.appendLine(buf, "{\"id\":3}", 2);

        List<String> lines = OutboxCodec.splitLines(buf);
        assertEquals(2, lines.size());
        assertEquals("{\"id\":2}", lines.get(0));
        assertEquals("{\"id\":3}", lines.get(1));
    }
}
