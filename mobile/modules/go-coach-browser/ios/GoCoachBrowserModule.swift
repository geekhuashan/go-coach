import ExpoModulesCore
import WebKit

public class GoCoachBrowserModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GoCoachBrowser")

    AsyncFunction("clearSession") { (promise: Promise) in
      HTTPCookieStorage.shared.removeCookies(since: Date.distantPast)
      URLCache.shared.removeAllCachedResponses()
      WKWebsiteDataStore.default().removeData(
        ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(),
        modifiedSince: Date.distantPast
      ) {
        promise.resolve(nil)
      }
    }.runOnQueue(.main)
  }
}
