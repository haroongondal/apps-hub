package expo.modules.aihubcore.core

import java.util.concurrent.CancellationException

// The reply for the app and what the request used.
class Served(val json: String, val service: Service, val count: JobCount)

// How one request ended. `message` is for the app only: a rejected request's text can repeat what was asked, so it is never written down.
class Outcome(val served: Served? = null, val error: String? = null, val message: String = "", val logged: Boolean = true, val cause: AiError? = null) {
  // Who asked, for what, through which service, when, and for a failure its kind, HTTP status and reply shape (field names and counts).
  fun row(pkg: String, job: Job, service: Service, now: Long) =
    LoggedCall(pkg, job.name.lowercase(), Settings.key(service), now, error, cause?.httpCode, cause?.fellBack == true, cause?.detail)
}

// Runs one request to its end. `claim` is true for whoever answers the app first. Once a cancel or the closing hub has, the stopped work throws
// whatever its thread was in (a timeout, an interrupt), which says nothing about the service or the hub, so it is neither written nor answered.
fun finishRequest(attachment: String, work: () -> Served, claim: () -> Boolean, write: (Outcome) -> Unit, answer: (Outcome) -> Unit) {
  val out = try {
    Outcome(work())
  } catch (e: AiError) {
    Outcome(error = e.kind.name.lowercase(), message = e.message.orEmpty(), cause = e)
  } catch (e: BadRequest) {
    Outcome(error = "invalid", message = e.message.orEmpty(), logged = false)
  } catch (e: CancellationException) {
    Outcome(error = "cancelled", message = "The request was cancelled.", logged = false)
  } catch (e: Exception) {
    Outcome(error = "internal", message = "AI hub hit an unexpected error. Try again.")
  } catch (e: OutOfMemoryError) {
    Outcome(error = "too_large", message = "This $attachment is too big. Send a smaller one.", logged = false)
  }
  if (!claim()) return
  write(out)
  answer(out)
}
