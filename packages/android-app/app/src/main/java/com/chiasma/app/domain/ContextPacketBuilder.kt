package com.chiasma.app.domain

import com.chiasma.app.data.ContextPacket

/**
 * ContextPacketBuilder - Kotlin port of packages/shared-core/src/context-packet.ts.
 * Guarantees tokenCount <= 300.
 */
object ContextPacketBuilder {

    const val MAX_PACKET_TOKENS = 300
    private const val CHARS_PER_TOKEN = 4

    fun estimateTokens(text: String): Int = (text.length + CHARS_PER_TOKEN - 1) / CHARS_PER_TOKEN

    fun truncateToTokens(text: String, maxTokens: Int): String {
        val safeMaxTokens = maxTokens.coerceAtLeast(1)
        val maxChars = safeMaxTokens * CHARS_PER_TOKEN
        if (text.length <= maxChars) return text

        var truncated = text.substring(0, (maxChars - 3).coerceAtLeast(1))
        val lastSentence = truncated.lastIndexOf(". ")
        if (lastSentence > maxChars * 0.5) {
            truncated = truncated.substring(0, lastSentence + 1)
        } else {
            val lastSpace = truncated.lastIndexOf(' ')
            if (lastSpace > maxChars * 0.5) {
                truncated = truncated.substring(0, lastSpace)
            }
        }
        return "$truncated..."
    }

    fun extractEntities(text: String, maxEntities: Int = 10): List<String> {
        val entities = linkedSetOf<String>()
        Regex("""\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b""").findAll(text).forEach { entities.add(it.value) }
        Regex("""\b[A-Z][A-Z_]{2,}\b""").findAll(text).forEach { entities.add(it.value) }
        Regex("""\b[a-z]+_[a-z_]+\b""").findAll(text).forEach { entities.add(it.value) }
        return entities.take(maxEntities)
    }

    fun build(rawText: String, source: String, surface: String): ContextPacket {
        var entities = extractEntities(rawText)
        val summaryText = rawText.trim().split(Regex("""\n\n+""")).firstOrNull() ?: rawText.trim()
        val overhead = estimateTokens("${entities.joinToString(" ")} $source") + 2
        val summaryBudget = (MAX_PACKET_TOKENS - overhead).coerceAtLeast(16)
        var finalSummary = truncateToTokens(summaryText, summaryBudget)

        var tokenCount = estimateTokens("$finalSummary ${entities.joinToString(" ")} $source")
        while (tokenCount > MAX_PACKET_TOKENS && entities.isNotEmpty()) {
            entities = entities.dropLast(1)
            tokenCount = estimateTokens("$finalSummary ${entities.joinToString(" ")} $source")
        }
        if (tokenCount > MAX_PACKET_TOKENS) {
            val allowed = (MAX_PACKET_TOKENS - estimateTokens(source) - 2).coerceAtLeast(1)
            finalSummary = truncateToTokens(finalSummary, allowed)
            tokenCount = estimateTokens("$finalSummary $source").coerceAtMost(MAX_PACKET_TOKENS)
        }

        return ContextPacket(
            summary = finalSummary,
            entities = entities,
            source = source,
            surface = surface,
            tokenCount = tokenCount,
            timestamp = java.time.Instant.now().toString(),
        )
    }
}
