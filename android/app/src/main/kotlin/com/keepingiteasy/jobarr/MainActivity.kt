package com.keepingiteasy.jobarr

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.ProgressBar
import android.widget.Toast
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.StorageController
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebResponse
import java.io.File

/** A small browser with the Jobarr extension built in. Sites stay signed in between visits. */
class MainActivity : Activity() {
    /** One open page. A link that opens a new window goes on top, and Back returns to the one below. */
    private class Page(val session: GeckoSession) { var url = ""; var back = false; var forward = false; var state: GeckoSession.SessionState? = null; var details = false; var loads = 0; var auth: ((String?) -> Unit)? = null; var authTo = "" }

    companion object {
        private var runtime: GeckoRuntime? = null
        private var extension: WebExtension? = null
        private var port: WebExtension.Port? = null
        private val pages = ArrayList<Page>()
        private var bridge: GeckoSession? = null // never shown
    }

    private lateinit var view: GeckoView
    private lateinit var address: EditText
    private lateinit var progress: ProgressBar
    private lateinit var prompts: Prompts
    private val stateFile by lazy { File(filesDir, "open-page.json") }
    private val page get() = pages.last()

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        prompts = Prompts(this)
        buildScreen()
        val rt = runtime ?: GeckoRuntime.create(applicationContext, GeckoRuntimeSettings.Builder().aboutConfigEnabled(false).consoleOutput(BuildConfig.DEBUG).remoteDebuggingEnabled(BuildConfig.DEBUG).build()).also { runtime = it }
        if (extension != null) { begun = true; pages.forEach(::listen); show(); open(intent); return }
        rt.webExtensionController.ensureBuiltIn("resource://android/assets/extension/", "jobarr@keepingiteasy.net").accept({ ext ->
            extension = ext
            ext!!.tabDelegate = object : WebExtension.TabDelegate { override fun onOpenOptionsPage(source: WebExtension) = runOnUiThread { details() } }
            pages.clear()
            add(newSession(), true)
            show()
            connect()
            view.postDelayed({ begin() }, 4000) // in case the extension never answers
        }, { e -> say("Jobarr could not start: ${e?.message}") })
    }

    /** Opens the page that links the app's buttons to the extension, and opens it again if Android stops it. */
    private fun connect() {
        val s = bridge ?: GeckoSession().also { bridge = it }
        s.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onCrash(session: GeckoSession) { port = null; connect() }
            override fun onKill(session: GeckoSession) { port = null; connect() }
        }
        val hear = object : WebExtension.MessageDelegate {
            override fun onConnect(p: WebExtension.Port) { port = p; p.setDelegate(fromExtension) }
            // Google sign-in for the Drive backup. The extension asks, the app shows Google's own page and hands back where it ended.
            override fun onMessage(nativeApp: String, message: Any, sender: WebExtension.MessageSender): GeckoResult<Any>? {
                val m = message as? JSONObject ?: return null
                val url = m.optString("auth")
                if (url.isEmpty()) return null
                val out = GeckoResult<Any>()
                runOnUiThread { signIn(url, m.optString("redirect"), m.optBoolean("interactive"), out) }
                return out
            }
        }
        extension!!.setMessageDelegate(hear, "jobarr")
        s.webExtensionController.setMessageDelegate(extension!!, hear, "jobarr")
        if (!s.isOpen) s.open(runtime!!)
        s.setPriorityHint(GeckoSession.PRIORITY_HIGH)
        s.loadUri(extension!!.metaData.baseUrl + "bridge.html")
    }

    private fun signIn(url: String, redirect: String, interactive: Boolean, out: GeckoResult<Any>) {
        var done = false
        fun end(back: String?) { if (done) return; done = true; out.complete(if (back != null) JSONObject().put("url", back) else JSONObject().put("error", if (interactive) "The sign-in page was closed." else "Google needs you to sign in again.")) }
        if (!url.startsWith("https://accounts.google.com/") || !redirect.startsWith("http://localhost/") || pages.isEmpty()) { end(null); return }
        if (interactive) {
            val p = add(newSession(), true)
            p.authTo = redirect; p.auth = ::end
            p.session.loadUri(url)
            show()
            return
        }
        // Renewing a sign-in needs no screen. Google answers at once, or it needs you.
        val s = newSession()
        fun close(back: String?) { end(back); runCatching { s.close() } }
        s.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLoadRequest(session: GeckoSession, r: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
                if (r.uri.startsWith(redirect)) { view.post { close(r.uri) }; return GeckoResult.deny() }
                return GeckoResult.allow()
            }
        }
        s.open(runtime!!)
        s.loadUri(url)
        view.postDelayed({ close(null) }, 25000)
    }

    private var begun = false
    /** The first page waits until earlier sign-ins are back in place. */
    private fun begin() { if (begun || isDestroyed) return; begun = true; if (!open(intent)) restore() }

    private val fromExtension = object : WebExtension.PortDelegate {
        override fun onPortMessage(message: Any, p: WebExtension.Port) {
            val m = message as? JSONObject ?: return
            if (m.optBoolean("ready")) { begin(); return }
            val run = m.optString("run")
            if (!m.optBoolean("ok")) say(m.optString("error", "Jobarr cannot run on this page."))
            else if (run == "remember") say("Remembered ${m.optInt("remembered")} answers.")
            else if (run == "writeAll" && m.optInt("writing") == 0) say("No open questions here.")
        }
        override fun onDisconnect(p: WebExtension.Port) { if (port === p) port = null }
    }

    // ---------- the screen ----------

    private fun buildScreen() {
        val px = resources.displayMetrics.density
        address = EditText(this).apply {
            hint = "Job address"; setSingleLine(); textSize = 15f
            inputType = EditorInfo.TYPE_CLASS_TEXT or EditorInfo.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO; setSelectAllOnFocus(true)
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
            setOnEditorActionListener { _, id, e ->
                if (id == EditorInfo.IME_ACTION_GO || e?.keyCode == KeyEvent.KEYCODE_ENTER) { go(text.toString()); true } else false
            }
        }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; visibility = View.INVISIBLE }
        view = GeckoView(this).apply { importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES } // lets a password manager see sign-in boxes
        val bar = LinearLayout(this)
        fun button(text: String, label: String, weight: Float, act: (View) -> Unit) = bar.addView(Button(this, null, android.R.attr.borderlessButtonStyle).apply {
            this.text = text; contentDescription = label; isAllCaps = false; textSize = 15f; minWidth = 0; minimumWidth = 0; setPadding(0, 0, 0, 0); setOnClickListener { v -> if (pages.isNotEmpty() || label == "Back") act(v) else say("Jobarr is still starting. Try again.") }
        }, LinearLayout.LayoutParams(0, (52 * px).toInt(), weight))
        button("←", "Back", 0.6f) { goBack() }
        button("Fill", "Fill this page", 1f) { send("fill") }
        button("Teach", "Teach Jobarr to fill this page", 1f) { send("teach") }
        button("Details", "My details", 1.2f) { details() }
        button("⋮", "More", 0.6f, ::menu)
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            isFocusableInTouchMode = true // so the address box is not chosen by itself
            addView(address, LinearLayout.LayoutParams(-1, -2))
            addView(progress, LinearLayout.LayoutParams(-1, (3 * px).toInt()))
            addView(view, LinearLayout.LayoutParams(-1, 0, 1f))
            addView(bar, LinearLayout.LayoutParams(-1, -2))
            setOnApplyWindowInsetsListener { v, i ->
                val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
                v.setPadding(b.left, b.top, b.right, b.bottom)
                WindowInsets.CONSUMED
            }
        })
        onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { goBack() }
    }

    private fun menu(anchor: View) = PopupMenu(this, anchor).run {
        listOf("Write all answers", "Remember what I typed", "Forward", "Reload", "Share this page", "Sign out of all sites", "Open job links in Jobarr").forEachIndexed { i, t -> menu.add(0, i, i, t) }
        setOnMenuItemClickListener {
            when (it.itemId) {
                0 -> send("writeAll")
                1 -> send("remember")
                2 -> page.session.goForward()
                3 -> page.session.reload()
                4 -> if (page.url.startsWith("http")) startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, page.url), null))
                5 -> AlertDialog.Builder(this@MainActivity).setMessage("Sign out of every job site in Jobarr? Your saved details stay.")
                    .setPositiveButton("Sign out") { _, _ ->
                        // Only what sites stored. Jobarr's own details live in the extension and are not touched.
                        port?.postMessage(JSONObject().put("run", "forget"))
                        val what = StorageController.ClearFlags.COOKIES or StorageController.ClearFlags.AUTH_SESSIONS
                        runtime!!.storageController.clearData(what).accept { page.session.reload(); say("Signed out.") }
                    }.setNegativeButton("Cancel", null).show()
                6 -> AlertDialog.Builder(this@MainActivity).setTitle("Open job links in Jobarr")
                    .setMessage("From any app: tap Share, then \"Open in Jobarr\".\n\nTo have other apps say \"Open in Jobarr\" where they now name your browser, choose Jobarr as the Browser app in Android's settings. Every link you tap will then open in Jobarr.")
                    .setPositiveButton("Open settings") { _, _ -> runCatching { startActivity(Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }.onFailure { say("Open Settings, Apps, Default apps, Browser app.") } }
                    .setNegativeButton("Close", null).show()
            }
            true
        }
        show()
    }

    fun say(text: String) = runOnUiThread { Toast.makeText(this, text, Toast.LENGTH_LONG).show() }

    private fun send(what: String) {
        hideKeyboard()
        if (!page.url.startsWith("http")) { say("Open a job application first."); return }
        val p = port ?: run { connect(); return say("Jobarr is still starting. Try again.") }
        p.postMessage(JSONObject().put("run", what))
    }

    private fun hideKeyboard() { address.clearFocus(); getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(address.windowToken, 0) }

    // ---------- pages ----------

    private fun newSession() = GeckoSession(GeckoSessionSettings.Builder().useTrackingProtection(false).build())

    private fun add(session: GeckoSession, open: Boolean, details: Boolean = false): Page {
        val p = Page(session).also { it.details = details }
        pages.add(p)
        listen(p)
        if (open) session.open(runtime!!)
        return p
    }

    private fun show() {
        val old = view.session
        if (old !== page.session) { if (old != null) view.releaseSession(); view.setSession(page.session) }
        pages.forEach { runtime!!.webExtensionController.setTabActive(it.session, it === page); it.session.setActive(it === page) }
        showAddress()
    }

    private fun showAddress() { if (!address.hasFocus()) address.setText(if (page.url.startsWith("http")) page.url else if (page.details) "My details" else "") }

    private fun drop(p: Page) {
        p.auth?.let { p.auth = null; it(null) }
        if (pages.size == 1) return
        val top = p === page
        pages.remove(p)
        if (top) show()
        p.session.close()
    }

    private fun goBack() {
        when {
            pages.isEmpty() -> moveTaskToBack(true) // still starting
            address.hasFocus() -> { hideKeyboard(); showAddress() }
            page.details && pages.size > 1 -> drop(page) // straight back to the job
            page.back -> page.session.goBack()
            pages.size > 1 -> drop(page)
            else -> moveTaskToBack(true)
        }
    }

    private fun details() {
        val ext = extension ?: return
        if (page.details) return
        add(newSession(), true, true).session.loadUri(ext.metaData.optionsPageUrl ?: (ext.metaData.baseUrl + "options.html"))
        show()
    }

    private fun go(text: String) {
        val t = text.trim()
        if (t.isEmpty() || pages.isEmpty()) return
        val url = when {
            Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(t) -> t
            !t.contains(' ') && Regex("^[\\w-]+(\\.[\\w-]+)+(:\\d+)?([/?#].*)?$").matches(t) -> "https://$t"
            else -> "https://www.google.com/search?q=" + Uri.encode(t)
        }
        hideKeyboard()
        while (page.details && pages.size > 1) drop(page)
        load(url)
    }

    /** Loads an address. If the page has not even started after a while it is stuck, so a fresh one takes its place. */
    private fun load(url: String, again: Boolean = true) {
        val p = page
        val before = p.loads
        p.session.loadUri(url)
        if (again) view.postDelayed({
            val i = pages.indexOf(p)
            if (i < 0 || p.loads != before || isDestroyed) return@postDelayed
            val fresh = Page(newSession())
            pages[i] = fresh
            listen(fresh)
            fresh.session.open(runtime!!)
            show()
            p.session.close()
            if (fresh === page) load(url, false)
            else fresh.session.loadUri(url)
        }, 7000)
    }

    /** A link opened with Jobarr, or text shared to it. */
    private fun open(i: Intent?): Boolean {
        val url = when (i?.action) {
            Intent.ACTION_VIEW -> i.dataString
            Intent.ACTION_SEND -> Regex("https?://\\S+").find(i.getStringExtra(Intent.EXTRA_TEXT) ?: "")?.value
            else -> null
        } ?: return false
        if (!url.startsWith("http", ignoreCase = true)) return false
        setIntent(Intent()) // handled, so turning the phone does not open it again
        go(url)
        return true
    }

    override fun onNewIntent(i: Intent) { super.onNewIntent(i); if (extension != null && pages.isNotEmpty() && begun) open(i) else if (i.action == Intent.ACTION_VIEW || i.action == Intent.ACTION_SEND) setIntent(i) } // still starting: open it once ready

    private fun restore() {
        val was = runCatching { GeckoSession.SessionState.fromString(stateFile.readText()) }.getOrNull()
        if (was != null && was.isNotEmpty()) page.session.restoreState(was)
        else page.session.loadUri(extension!!.metaData.baseUrl + "home.html")
    }

    override fun onStop() {
        super.onStop()
        if (begun) port?.postMessage(JSONObject().put("run", "keep"))
        if (!begun) return // nothing new to keep yet
        val p = pages.lastOrNull { !it.details && it.url.startsWith("http") }
        runCatching { if (p?.state != null) stateFile.writeText(p.state.toString()) }
    }

    override fun onDestroy() { if (view.session != null) view.releaseSession(); super.onDestroy() }

    override fun onActivityResult(code: Int, result: Int, data: Intent?) { super.onActivityResult(code, result, data); prompts.picked(code, if (result == RESULT_OK) data else null) }

    private fun listen(p: Page) {
        val s = p.session
        s.promptDelegate = prompts
        s.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onPageStart(session: GeckoSession, url: String) { p.loads++; if (p === page) progress.visibility = View.VISIBLE }
            override fun onPageStop(session: GeckoSession, success: Boolean) { if (p === page) progress.visibility = View.INVISIBLE }
            override fun onProgressChange(session: GeckoSession, n: Int) { if (p === page) progress.progress = n }
            override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) { p.state = state }
        }
        s.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLocationChange(session: GeckoSession, url: String?, perms: List<GeckoSession.PermissionDelegate.ContentPermission>, gesture: Boolean) { p.url = url ?: ""; if (p === page) showAddress() }
            override fun onCanGoBack(session: GeckoSession, can: Boolean) { p.back = can }
            override fun onCanGoForward(session: GeckoSession, can: Boolean) { p.forward = can }
            override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
                val child = newSession()
                view.post { add(child, false); show() } // the engine opens it itself
                return GeckoResult.fromValue(child)
            }
            override fun onLoadRequest(session: GeckoSession, r: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
                if (p.authTo.isNotEmpty() && r.uri.startsWith(p.authTo)) { val cb = p.auth; p.auth = null; cb?.invoke(r.uri); view.post { drop(p) }; return GeckoResult.deny() }
                val scheme = Uri.parse(r.uri).scheme?.lowercase()
                if (scheme == "mailto" || scheme == "tel") { runCatching { startActivity(Intent(if (scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_SENDTO, Uri.parse(r.uri))) }; return GeckoResult.deny() }
                // Other apps are never opened from a page.
                return if (scheme in setOf("http", "https", "about", "blob", "data", "moz-extension", "resource")) GeckoResult.allow() else GeckoResult.deny()
            }
        }
        s.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onCloseRequest(session: GeckoSession) = drop(p)
            override fun onCrash(session: GeckoSession) = revive(p)
            override fun onKill(session: GeckoSession) = revive(p)
            override fun onExternalResponse(session: GeckoSession, response: WebResponse) = prompts.save(response)
        }
    }

    /** Android can stop a page in the background to free memory. Bring it back where it was. */
    private fun revive(p: Page) {
        if (!p.session.isOpen) p.session.open(runtime!!)
        val was = p.state
        if (was != null) p.session.restoreState(was) else if (p.url.isNotEmpty()) p.session.loadUri(p.url)
    }
}
