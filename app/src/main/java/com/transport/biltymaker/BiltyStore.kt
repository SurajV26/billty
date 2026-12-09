package com.transport.biltymaker

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

internal class BiltyStore(context: Context) : SQLiteOpenHelper(context, "bilties.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE state_parts (part INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun read(): String = buildString {
        readableDatabase.rawQuery("SELECT payload FROM state_parts ORDER BY part", null).use { cursor ->
            while (cursor.moveToNext()) append(cursor.getString(0))
        }
    }

    fun write(state: String) {
        require(state.length <= 48_000_000) { "Local records are too large to save." }
        val parsed = JSONObject(state)
        require(parsed.optJSONObject("settings") != null && parsed.optJSONArray("records") is JSONArray) {
            "The local records are invalid."
        }
        val db = writableDatabase
        val chunks = mutableListOf<String>()
        var start = 0
        while (start < state.length) {
            var end = minOf(start + 100_000, state.length)
            if (end < state.length && state[end - 1].isHighSurrogate()) end--
            chunks.add(state.substring(start, end))
            start = end
        }
        // Chunking avoids Android's CursorWindow row limit for large backups.
        db.beginTransaction()
        try {
            val existing = mutableMapOf<Int, String>()
            db.rawQuery("SELECT part, payload FROM state_parts", null).use { cursor ->
                while (cursor.moveToNext()) existing[cursor.getInt(0)] = cursor.getString(1)
            }
            for ((index, value) in chunks.withIndex()) {
                if (existing[index] == value) continue
                db.insertWithOnConflict("state_parts", null, ContentValues().apply {
                    put("part", index)
                    put("payload", value)
                }, SQLiteDatabase.CONFLICT_REPLACE).also { check(it != -1L) }
            }
            db.delete("state_parts", "part >= ?", arrayOf(chunks.size.toString()))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }
}
