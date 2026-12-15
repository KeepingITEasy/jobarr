package com.keepingiteasy.jobarr

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.URLUtil
import android.widget.EditText
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PromptDelegate
import org.mozilla.geckoview.GeckoSession.PromptDelegate.DateTimePrompt.Type
import org.mozilla.geckoview.WebResponse
import java.io.File
import java.time.LocalDate
import java.util.UUID
import kotlin.concurrent.thread

/** Everything a page can ask for: files, dropdowns, dates and messages. */
class Prompts(private val on: MainActivity) : PromptDelegate {
    private val uploads = File(on.cacheDir, "uploads")
    private var asking: Pair<PromptDelegate.FilePrompt, GeckoResult<PromptDelegate.PromptResponse>>? = null

    private fun ask(p: PromptDelegate.BasePrompt, title: String?, build: AlertDialog.Builder.(GeckoResult<PromptDelegate.PromptResponse>) -> Unit): GeckoResult<PromptDelegate.PromptResponse> {
        val r = GeckoResult<PromptDelegate.PromptResponse>()
        AlertDialog.Builder(on).setTitle(title).apply { build(r) }.setOnDismissListener { if (!p.isComplete) r.complete(p.dismiss()) }.show()
        return r
    }

    override fun onAlertPrompt(s: GeckoSession, p: PromptDelegate.AlertPrompt) = ask(p, p.title) { setMessage(p.message).setPositiveButton("OK", null) }

    override fun onButtonPrompt(s: GeckoSession, p: PromptDelegate.ButtonPrompt) = ask(p, p.title) { r ->
        setMessage(p.message)
        setPositiveButton("OK") { _, _ -> r.complete(p.confirm(PromptDelegate.ButtonPrompt.Type.POSITIVE)) }
        setNegativeButton("Cancel") { _, _ -> r.complete(p.confirm(PromptDelegate.ButtonPrompt.Type.NEGATIVE)) }
    }

    override fun onTextPrompt(s: GeckoSession, p: PromptDelegate.TextPrompt): GeckoResult<PromptDelegate.PromptResponse> {
        val box = EditText(on).apply { setText(p.defaultValue) }
        return ask(p, p.title) { r -> setMessage(p.message).setView(box).setPositiveButton("OK") { _, _ -> r.complete(p.confirm(box.text.toString())) }.setNegativeButton("Cancel", null) }
    }

    override fun onBeforeUnloadPrompt(s: GeckoSession, p: PromptDelegate.BeforeUnloadPrompt) = ask(p, "Leave this page?") { r ->
        setMessage("What you typed may be lost.")
        setPositiveButton("Leave") { _, _ -> r.complete(p.confirm(AllowOrDeny.ALLOW)) }
        setNegativeButton("Stay") { _, _ -> r.complete(p.confirm(AllowOrDeny.DENY)) }
    }

    override fun onChoicePrompt(s: GeckoSession, p: PromptDelegate.ChoicePrompt): GeckoResult<PromptDelegate.PromptResponse> {
        // Groups become plain headings above their choices.
        val all = p.choices.flatMap { c -> c.items?.let { g -> listOf(c to true) + g.map { it to false } } ?: listOf(c to false) }.filter { !it.first.separator }
        val names = all.map { (c, head) -> if (head) "— ${c.label} —" else c.label }.toTypedArray()
        return ask(p, p.title) { r ->
            if (p.type == PromptDelegate.ChoicePrompt.Type.MULTIPLE) {
                val on = all.map { it.first.selected }.toBooleanArray()
                setMultiChoiceItems(names, on) { _, i, v -> on[i] = v }
                setPositiveButton("Done") { _, _ -> r.complete(p.confirm(all.filterIndexed { i, c -> on[i] && !c.second && !c.first.disabled }.map { it.first }.toTypedArray())) }
            } else setSingleChoiceItems(names, all.indexOfFirst { it.first.selected }) { d, i ->
                if (!all[i].second && !all[i].first.disabled) { r.complete(p.confirm(all[i].first)); d.dismiss() }
            }
            setNegativeButton("Cancel", null)
        }
    }

    override fun onDateTimePrompt(s: GeckoSession, p: PromptDelegate.DateTimePrompt): GeckoResult<PromptDelegate.PromptResponse>? {
        val was = p.defaultValue.orEmpty()
        if (p.type != Type.DATE && p.type != Type.MONTH) {
            // Times and weeks are rare on applications, so they are typed.
            val box = EditText(on).apply { setText(was); hint = when (p.type) { Type.TIME -> "14:30"; Type.WEEK -> "2027-W05"; else -> "2027-01-31T14:30" } }
            return ask(p, p.title) { r -> setView(box).setPositiveButton("OK") { _, _ -> r.complete(p.confirm(box.text.toString())) }.setNegativeButton("Cancel", null) }
        }
        val start = runCatching { LocalDate.parse(if (was.length == 7) "$was-01" else was) }.getOrElse { LocalDate.now() }
        val r = GeckoResult<PromptDelegate.PromptResponse>()
        DatePickerDialog(on, { _, y, m, d -> r.complete(p.confirm(LocalDate.of(y, m + 1, d).toString().take(if (p.type == Type.MONTH) 7 else 10))) }, start.year, start.monthValue - 1, start.dayOfMonth)
            .apply { setOnDismissListener { if (!p.isComplete) r.complete(p.dismiss()) } }.show()
        return r
    }

    // ---------- files ----------

    override fun onFilePrompt(s: GeckoSession, p: PromptDelegate.FilePrompt): GeckoResult<PromptDelegate.PromptResponse>? {
        asking?.let { (old, r) -> if (!old.isComplete) r.complete(old.dismiss()) }
        val r = GeckoResult<PromptDelegate.PromptResponse>()
        asking = p to r
        val types = p.mimeTypes.orEmpty().mapNotNull { t -> if (t.contains('/')) t else android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(t.trimStart('.').lowercase()) }.distinct()
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.singleOrNull() ?: "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.type == PromptDelegate.FilePrompt.Type.MULTIPLE)
        if (types.size > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
        @Suppress("DEPRECATION") runCatching { on.startActivityForResult(i, 7) }.onFailure { asking = null; r.complete(p.dismiss()) }
        return r
    }

    fun picked(code: Int, data: Intent?) {
        if (code != 7) return
        val (p, r) = asking ?: return
        asking = null
        val uris = data?.clipData?.let { c -> (0 until c.itemCount).map { c.getItemAt(it).uri } } ?: listOfNotNull(data?.data)
        if (uris.isEmpty()) { r.complete(p.dismiss()); return }
        thread {
            uploads.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 3_600_000 }?.forEach { it.deleteRecursively() }
            val files = runCatching { uris.map(::copy) }.getOrNull()
            on.runOnUiThread {
                if (files == null) { on.say("That file could not be opened."); r.complete(p.dismiss()) }
                else r.complete(if (files.size == 1) p.confirm(on, files[0]) else p.confirm(on, files.toTypedArray()))
            }
        }
    }

    // The page gets a private copy that keeps the file's own name.
    private fun copy(uri: Uri): Uri {
        val name = on.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "file"
        val to = File(File(uploads, UUID.randomUUID().toString()).apply { mkdirs() }, name.replace(Regex("[/\\\\]"), "_").trimStart('.'))
        on.contentResolver.openInputStream(uri)!!.use { i -> to.outputStream().use { i.copyTo(it) } }
        return Uri.fromFile(to)
    }

    /** Saves a download in the phone's Downloads folder. */
    fun save(w: WebResponse) {
        val body = w.body ?: return
        val head = w.headers.entries.associate { it.key.lowercase() to it.value }
        val type = head["content-type"]?.substringBefore(';') ?: "application/octet-stream"
        val name = URLUtil.guessFileName(w.uri, head["content-disposition"], type)
        thread {
            val done = runCatching {
                val uri = on.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, type) })!!
                on.contentResolver.openOutputStream(uri)!!.use { o -> body.use { it.copyTo(o) } }
            }.isSuccess
            on.say(if (done) "Saved $name in Downloads." else "That download did not finish.")
        }
    }
}
