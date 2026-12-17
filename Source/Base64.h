#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace lowdown
{
/** Decodes base64 text (padding optional, line breaks ignored). Returns false on a character that is not base64. */
inline bool decodeBase64 (const char* s, size_t len, std::vector<uint8_t>& out)
{
    struct Table
    {
        int8_t v[256];
        Table()
        {
            for (auto& x : v) x = -1;
            const char* a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            for (int i = 0; i < 64; ++i) v[(uint8_t) a[i]] = (int8_t) i;
            v[(uint8_t) '-'] = 62;   // the URL-safe alphabet is accepted as well
            v[(uint8_t) '_'] = 63;
        }
    };
    static const Table table;

    out.clear();
    out.reserve (len / 4 * 3 + 3);
    uint32_t acc = 0;
    int bits = 0;

    for (size_t i = 0; i < len; ++i)
    {
        const auto c = (uint8_t) s[i];
        if (c == '=') break;
        if (c == '\n' || c == '\r' || c == ' ' || c == '\t') continue;
        const int v = table.v[c];
        if (v < 0) return false;
        acc = (acc << 6) | (uint32_t) v;
        bits += 6;
        if (bits >= 8)
        {
            bits -= 8;
            out.push_back ((uint8_t) ((acc >> bits) & 0xffu));
        }
    }
    return true;
}

/** 16-bit little-endian PCM bytes to floats in -1..1. */
inline void pcm16ToFloat (const std::vector<uint8_t>& bytes, std::vector<float>& out)
{
    const size_t n = bytes.size() / 2;
    out.resize (n);
    for (size_t i = 0; i < n; ++i)
    {
        const auto v = (int16_t) (uint16_t) (bytes[2 * i] | (bytes[2 * i + 1] << 8));
        out[i] = (float) v * (1.0f / 32768.0f);
    }
}
} // namespace lowdown
