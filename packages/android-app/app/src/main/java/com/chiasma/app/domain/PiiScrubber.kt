package com.chiasma.app.domain

/**
 * PII Scrubber - Kotlin port of packages/shared-core/src/pii-scrubber.ts.
 * Runs entirely on-device before any Firestore write (NFR-05).
 */
object PiiScrubber {

    const val REDACTION_PLACEHOLDER = "[REDACTED_PII]"

    private data class Pattern(val type: String, val regex: Regex)

    private val PATTERNS = listOf(
        Pattern("stripe-key", Regex("""\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{24,}\b""")),
        Pattern("aws-key", Regex("""\bAKIA[0-9A-Z]{16}\b""")),
        Pattern("google-api-key", Regex("""\bAIza[0-9A-Za-z\-_]{35}\b""")),
        Pattern("jwt-token", Regex("""\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b""")),
        Pattern("bearer-token", Regex("""(?i)\bBearer\s+[A-Za-z0-9._\-+/=]{20,}\b""")),
        Pattern(
            "private-key",
            Regex("""-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----"""),
        ),
        Pattern("email", Regex("""\b[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}\b""")),
        Pattern("credit-card", Regex("""\b\d(?:[ -]?\d){12,18}\b""")),
        Pattern("phone", Regex("""\+?\d{1,3}?[ .-]?\(?\d{1,4}\)?[ .-]?\d{3,5}[ .-]?\d{3,5}\b""")),
    )

    data class PiiMatch(
        val type: String,
        val matched: String,
        val start: Int,
        val end: Int,
    )

    data class ScrubResult(
        val redacted: String,
        val matches: List<PiiMatch>,
        val hasPii: Boolean,
    )

    fun scrub(text: String): ScrubResult {
        val rawMatches = mutableListOf<PiiMatch>()

        for (pattern in PATTERNS) {
            for (matchResult in pattern.regex.findAll(text)) {
                rawMatches.add(
                    PiiMatch(
                        type = pattern.type,
                        matched = matchResult.value,
                        start = matchResult.range.first,
                        end = matchResult.range.last + 1,
                    ),
                )
            }
        }

        rawMatches.sortWith(compareBy<PiiMatch> { it.start }.thenByDescending { it.end })

        // Merge overlapping intervals so slicing never corrupts text offsets
        val merged = mutableListOf<PiiMatch>()
        for (m in rawMatches) {
            val prev = merged.lastOrNull()
            if (prev != null && m.start < prev.end) {
                if (m.end > prev.end) {
                    merged[merged.lastIndex] = prev.copy(
                        end = m.end,
                        matched = text.substring(prev.start, m.end),
                    )
                }
                continue
            }
            merged.add(m)
        }

        var redacted = text
        for (i in merged.indices.reversed()) {
            val m = merged[i]
            redacted = redacted.substring(0, m.start) +
                REDACTION_PLACEHOLDER +
                redacted.substring(m.end)
        }

        return ScrubResult(
            redacted = redacted,
            matches = merged,
            hasPii = merged.isNotEmpty(),
        )
    }

    fun containsPii(text: String): Boolean {
        return PATTERNS.any { pattern -> pattern.regex.containsMatchIn(text) }
    }
}
