package expo.modules.gocoachbrowser

import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GoCoachBrowserModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GoCoachBrowser")

    AsyncFunction("clearSession") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("CONTEXT_UNAVAILABLE", "Browser session cleanup is not available.", null)
      } else {
        WebStorage.getInstance().deleteAllData()
        val cleaner = WebView(context)
        cleaner.clearCache(true)
        cleaner.clearHistory()
        cleaner.clearFormData()
        cleaner.destroy()
        val manager = CookieManager.getInstance()
        manager.removeAllCookies {
          manager.flush()
          promise.resolve(null)
        }
      }
    }.runOnQueue(Queues.MAIN)
  }
}
