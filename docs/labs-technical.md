# Lab Module — Technical Reference

This document covers the internal architecture of the lab workflows in `openmrs-module-pihapps`. It is intended as a working reference for developers who need to understand how the pieces fit together without re-reading every file from scratch.

---

## Module Structure

```
api/src/main/java/org/openmrs/module/pihapps/
  PihAppsConfig.java                     # Spring component; top-level config facade
  PihAppsService.java                    # Service interface for all lab data operations
  orders/
    LabOrderConfig.java                  # All lab configuration resolved from global properties
    LabTestCategory.java                 # Domain object: a category concept + its test concepts
    OrderSearchCriteria.java             # Search parameters for getOrders / getPatientsWithOrders
    OrderSearchResult.java               # Paginated result wrapper for orders
    OrderStatus.java                     # Enum: ACTIVE, EXPIRED, STOPPED
    OrderFulfillmentStatus.java          # Enum combining order+fulfiller status for UI filtering
    PatientWithOrders.java               # Patient + their list of orders
    PatientWithOrdersSearchResult.java   # Paginated result wrapper for patient-grouped orders
    EncounterFulfillingOrders.java       # Links a specimen collection encounter to its orders

omod/src/main/java/org/openmrs/module/pihapps/
  rest/
    LabOrderRestController.java          # GET /labOrder, GET /patientsWithOrders, POST /markOrdersAsNotPerformed
    LabResultsRestController.java        # GET /labResults
    EncounterFulfillingOrdersResource.java  # REST resource: GET/POST /encounterFulfillingOrders
    PihAppsConfigRestController.java     # GET /config — serializes PihAppsConfig to JSON
    OrderWithFulfillerDetailsResource.java  # Extends order resource with fulfillerEncounter
    ExtendedConceptResource.java         # Extends concept resource with displayStringForLab
  page/controller/labs/
    LabOrderPageController.java          # labOrder.gsp — injects test categories + order reasons
    LabOrdersPageController.java         # labOrders.gsp — injects patient wrapper
    LabOrderListPageController.java      # labOrderList.gsp — injects session/visit location
    LabPatientListPageController.java    # labPatientList.gsp — injects location + default status
    LabPatientReceptionPageController.java  # labPatientReception.gsp — injects patient + config
    PatientLabResultsPageController.java # patientLabResults.gsp — injects patient + config
  htmlformentry/labs/
    LabOrderTagHandler.java              # Processes <pihLabOrder> tag
    LabOrderWidget.java                  # Renders category/test/reason widget in forms
    LabOrderWidgetConfig.java            # Holds widget configuration (concepts→categories/reasons)

omod/src/main/webapp/
  pages/labs/
    labOrders.gsp                        # Patient-specific order history
    labOrder.gsp                         # Order entry page
    labOrderList.gsp                     # System-wide order list + inline forms
    labPatientList.gsp                   # Patient dashboard (grouped by patient)
    labPatientReception.gsp              # Per-patient specimen collection
    labResultsByLabId.gsp                # Enter or validate a patient's results, grouped by Lab ID
    patientLabResults.gsp                # Patient result history
  fragments/labs/
    specimenCollectionEncounter.gsp      # Specimen collection form (inline in multiple pages)
    recordLabResults.gsp                 # Results entry form for one order (inline in labOrderList)
    recordOrderNotFulfilled.gsp          # Not-performed reason form (inline in multiple pages)
    selectedOrders.gsp                   # Read-only order display used within forms
    patientLabTrends.gsp                 # Chart.js trend chart (inline in patientLabResults)
  resources/scripts/labs/
    renderLabOrdersByCategory.js         # HTMLFormEntry widget renderer
  resources/styles/labs/
    labs.css, labOrder.css, orderEntry.css, renderLabOrdersByCategory.css
```

---

## Configuration Architecture

All configuration lives in `LabOrderConfig` (api), which is a plain Spring-managed bean (not a `@Component`; wired manually via `applicationContext-service.xml` or equivalent). `PihAppsConfig` is the top-level `@Component` that holds a reference to `LabOrderConfig` and exposes display-formatting settings (date formats, locale, primary identifier type).

`LabOrderConfig` reads global properties through `ConfigUtil.getGlobalProperty()` / `ConfigUtil.getProperty()`. Many properties have fallbacks to legacy property names from earlier modules:

```
pihapps.labs.X  →  labworkflowowa.X  →  orderentryowa.X  →  core default
```

The frontend fetches config via `GET /rest/v1/pihapps/config?v=custom:(...)`. The custom representation syntax allows callers to request exactly the fields they need, which keeps payloads small. Every page/fragment fetches this endpoint at load time rather than receiving config from the server-side controller.

### Key configuration methods in `LabOrderConfig`

| Method | Property | Purpose |
|---|---|---|
| `getLabOrderablesConceptSet()` | `orderentryowa.labOrderablesConceptSet` | Root concept set; its members are categories, each category's members are orderable tests |
| `getAvailableLabTestsByCategory()` | — | Walks the concept set; optionally filters by `laboratorymanagement.currentLabRequestFormConceptIDs` |
| `getOrderReasonsMap()` | `orderentryowa.orderReasonsMap` | Returns `Map<Concept, List<Concept>>`; reason concepts resolved from set members or answers |
| `getLabTestOrderType()` | `pihapps.labs.labOrderType` | Falls back through labworkflowowa, laboratorymanagement, then core UUID |
| `getTestOrderTypes()` | — | All order types whose Java class is assignable from `TestOrder` |
| `getLabOrderEncounterType/Role()` | `pihapps.labs.labOrderEncounterType/Role` | Used when placing/discontinuing orders |
| `getSpecimenCollectionEncounterType/Role()` | `pihapps.labs.specimenCollectionEncounterType/Role` | Used when saving specimen collection encounters |
| `getCollectResultComments()` | `pihapps.labs.collectResultComments` | Defaults `true`; controls comment field in results entry |
| `getRequireResultValidation()` | `pihapps.labs.requireResultValidation` | Defaults `false`; see [Result validation](#result-validation) |
| `getMultipleAnswerConceptsReference()` | `pihapps.labs.multipleAnswerConcepts` | Falls back to `laboratorymanagement.multipleAnswerConceptIds`; returns raw property string |
| `getMultipleAnswerConcepts()` | — | Resolves the reference string to `List<Concept>`; result is cached and invalidated when the property value changes |

---

## Status Model

Understanding how order status is represented is essential for working with the filtering and display logic.

### `OrderStatus` (api enum)
Three values mapped from OpenMRS core order state:
- `ACTIVE` — order is current (not stopped/expired/voided)
- `EXPIRED` — past auto-expire date
- `STOPPED` — explicitly discontinued

### `Order.FulfillerStatus` (OpenMRS core enum)
- `null` — no action taken yet (specimen not yet collected)
- `RECEIVED` — specimen received / collected (set by specimen collection encounter)
- `IN_PROGRESS` — lab is working on it
- `ON_HOLD`
- `COMPLETED` — results entered
- `EXCEPTION` — not performed / could not complete
- `DECLINED`

### `OrderFulfillmentStatus` (api enum)
A composite status that combines `OrderStatus` + `FulfillerStatus` into user-facing filter values:

| Enum value | OrderStatus | FulfillerStatuses | Include null fulfiller? |
|---|---|---|---|
| `AWAITING_FULFILLMENT` | ACTIVE | RECEIVED | yes (not yet collected) |
| `IN_FULFILLMENT` | — | IN_PROGRESS, ON_HOLD | — (excludes orders awaiting validation) |
| `AWAITING_VALIDATION` | — | IN_PROGRESS | — (only orders awaiting validation) |
| `COMPLETED_FULFILLMENT` | — | COMPLETED | — |
| `UNABLE_TO_COMPLETE_FULFILLMENT` | — | EXCEPTION, DECLINED | — |
| `EXPIRED_BEFORE_FULFILLMENT` | EXPIRED | RECEIVED | yes |
| `CANCELLED_BEFORE_FULFILLMENT` | STOPPED | RECEIVED | yes |

Note: `AWAITING_FULFILLMENT` includes both null fulfiller status (never collected) and `RECEIVED` status (specimen collected but fulfiller not yet updated), because specimen collection sets the fulfiller status to `RECEIVED`.

An order awaits validation when its fulfiller status is `IN_PROGRESS` and its latest non-voided result validation
event (see below) is `RESULTS_SUBMITTED`. `AWAITING_VALIDATION` is only offered as a filter option when result
validation is required, and only then does `IN_FULFILLMENT` exclude orders awaiting validation.

### Result validation

When `pihapps.labs.requireResultValidation` is `true`, results are entered by one user and validated by another.
Validation is per order. With it `false` (the default), no events are recorded and results are saved `FINAL`.

**Order fulfillment events.** Table `pihapps_order_fulfillment_event` (entity `OrderFulfillmentEvent`) records the
steps of an order's fulfillment, one append-only row per event:

| Column | Notes |
|---|---|
| `order_fulfillment_event_id`, `uuid` | |
| `order_id` | the order |
| `event_type` | `OrderFulfillmentEventType`, stored by name |
| `comment` | the reason results were returned, or the validator's note |
| `event_datetime` | when it happened |
| `creator`, `date_created` | who recorded it, and when |
| `voided`, `voided_by`, `date_voided`, `void_reason` | an event entered in error is voided, not deleted |

The result validation event types (`OrderFulfillmentEventType.RESULT_VALIDATION`):

| Event type | Recorded by | Order fulfiller status after |
|---|---|---|
| `RESULTS_SUBMITTED` | `saveEncounterFulfillingOrders`, when results are submitted as `COMPLETED` | `IN_PROGRESS` |
| `RESULTS_RETURNED` | `returnLabResultsForCorrection`, with the reason as comment | `IN_PROGRESS` |
| `RESULTS_VALIDATED` | `validateLabResults`, with an optional comment | `COMPLETED` |
| `RESULTS_WITHDRAWN` | `saveEncounterFulfillingOrders`, `markOrdersAsNotFulfilled` and `revertOrdersToOrdered`, when an order whose results await validation leaves `IN_PROGRESS` (not performed, reverted...) | any but `IN_PROGRESS` |

An order's validation state is its latest non-voided event of these types: submitted (awaiting validation), returned
(back with the lab), validated, withdrawn, or none (the lab is still entering results). A withdrawn submission does
not await validation again when the order is later in progress again: the lab submits again.

`RESULTS_AMENDED` is recorded by `saveEncounterFulfillingOrders` when the results of a `COMPLETED` order change
(added, changed or removed) while validation is on. It is not one of the validation event types, so it does not change
whether the order awaits validation; it lets changes made after validation be listed and reviewed. Saving
`RESULTS_VALIDATED` or `RESULTS_RETURNED` events through `saveOrderFulfillmentEvent` requires the validate privilege.

**Result obs status.** Result obs are the obs linked to the order whose concept is the ordered concept or one of its
set members, recursively (`getLabResultConcepts`). Specimen obs, such as the lab identifier and received date, are
not result obs and stay `FINAL`.
- `saveEncounterFulfillingOrders` never completes an order that is not already `COMPLETED`: an order submitted as
  `COMPLETED` is saved as `IN_PROGRESS` and `RESULTS_SUBMITTED` is recorded, unless it already awaits validation.
  New result obs of such an order are saved `PRELIMINARY`. This is enforced on the server, whatever the client sends.
- `validateLabResults` sets the order's non-voided `PRELIMINARY` result obs to `FINAL` in place, by allowing the
  `status` property through `ImmutableObsInterceptor` for the current thread. The obs keep their ids; obs have no
  `changedBy`, so the `RESULTS_VALIDATED` event records who validated and when. Being an in-place update, it does
  not go through `ObsService.saveObs`, so obs save hooks and events do not fire for it, and since obs have no
  `date_changed`, tools that find changed obs by date (incremental exports, sync) do not see it either: they should
  read `pihapps_order_fulfillment_event` for validations.
- A result edited on a `COMPLETED` order is saved by core as `AMENDED`, and a result added to it is saved `FINAL`.
  The order stays `COMPLETED`; with validation on, `RESULTS_AMENDED` is recorded.
- `GET /labResults` returns obs of any status unless the client passes `status`. With validation on, the patient lab
  results page and the trends fragment pass `FINAL` and `AMENDED`; results not linked to an order are `FINAL` by
  default.
- Only those two pages hide results awaiting validation. Anything else that shows obs (other pages, forms, reports,
  FHIR) shows `PRELIMINARY` obs unless it filters on status, so an implementation that turns validation on must check
  each place its users see lab results. Results saved other than through `saveEncounterFulfillingOrders` (a lab
  machine integration, `POST /obs`) are `FINAL` unless their writer uses `getNewLabResultStatus`.
- Turning validation off makes those pages show any leftover `PRELIMINARY` results, and the `AWAITING_VALIDATION` filter then
  matches all `IN_PROGRESS` orders (the option is not offered when validation is off).

**Validating.** `validateLabResults` and `returnLabResultsForCorrection` require the
`Task: pihapps.labs.validateResults` privilege (`LabOrderConfig.PRIVILEGE_VALIDATE_RESULTS`). Validators also need
core `Edit Orders`, as validating calls `OrderService.updateOrderFulfillerStatus`. Both check
every order before changing anything. They throw an `APIException` naming the first order
that:
- is not awaiting validation (not `IN_PROGRESS`, or its latest validation event is not `RESULTS_SUBMITTED`), or
- has results the current user entered, changed or removed, or submitted (`getLabResultEditors`): the creators and
  voiders of the order's result obs, voided ones included, and the creators of its `RESULTS_SUBMITTED` events since
  its results were last validated, eg whoever submits results that a lab machine recorded.
`validateLabResults` is also given the uuids of the results the validator reviewed, for each order (the validation
`GET` returns them as `results`), and fails if they are no longer the order's non-voided results, eg the lab changed a
result after the validator opened the page.

`canValidateLabResults(order, user)` answers the same question for one order and user. Returning results requires
a non-blank reason; the order stays `IN_PROGRESS` with its results `PRELIMINARY` until the lab submits again.
Marking an order not performed (`EXCEPTION` or `DECLINED`) works as without validation, including for an order
that is already `COMPLETED`.

The results form labels its `COMPLETED` choice "Submit for validation", except for an order that is already
`COMPLETED`, where saving amends its results and "In progress" is not offered.

Results are the obs linked to the order whose concept is the ordered concept or one of its set members, and the
members of their obs groups (`getLabResultObs`). The results of an ordered panel are recorded in one obs group of
the panel concept, linked to the order, whatever their type: a member test's result is an obs in it, a member that is a
panel itself is a group in it, with its tests' results, and a member's result entered by an editor (a single obs or a
group) goes in it too. A test ordered on its own is recorded as a top-level obs (or group, from an editor). Results
saved before a member's result was moved into a group stay where they are. Results entered by an implementation's own editor are
saved through `saveEncounterFulfillingOrders` too (`editorResults`), so they get the same status and validation as
the order's other results. Code that saves results of a lab order some other way gives its new obs the status
`PihAppsService.getNewLabResultStatus(order)` returns.

The lab order list has a built-in "Validate lab results" action, on each order awaiting validation and on each
patient row with one, when validation is on and the user has `Task: pihapps.labs.validateResults`. It opens
`labResultsByLabId.page` in validate mode for the patient.

---

## REST API

All endpoints are under `/openmrs/ws/rest/v1/pihapps/`.

### `GET /labOrder`

Searches orders with pagination. Delegates to `PihAppsService.getOrders(OrderSearchCriteria)`.

| Parameter | Type | Notes |
|---|---|---|
| `patient` | UUID | Patient filter |
| `labTest` | UUID | Concept filter |
| `orderType` | UUID (repeatable) | If omitted, defaults to all `TestOrder` subtypes |
| `orderLocation` | UUID (repeatable) | Filters by order encounter location |
| `activatedOnOrAfter` | `yyyy-MM-dd` | |
| `activatedOnOrBefore` | `yyyy-MM-dd` | |
| `accessionNumber` | string | |
| `orderFulfillmentStatus` | `OrderFulfillmentStatus` enum name (repeatable) | |
| `sortBy` | `field-DIRECTION` (repeatable) | e.g. `dateActivated-desc` |
| `v` | custom representation | Standard OpenMRS REST `v` param |
| `startIndex`, `limit` | int | Pagination |

Returns a standard paged result. The response includes `results` and `totalCount`.

The `Order` representation used by the pages requests additional computed properties including `fulfillerEncounter` (from `OrderWithFulfillerDetailsResource`) and `reasonOrderNotFulfilled`.

### `GET /patientsWithOrders`

Same parameters as `/labOrder`. Returns patients grouped with their matching orders. Delegates to `PihAppsService.getPatientsWithOrders()`.

### `POST /markOrdersAsNotPerformed`

Body:
```json
{
  "orders": ["order-uuid-1", "order-uuid-2"],
  "reason": "concept-uuid-or-reference"
}
```

Sets fulfiller status to `EXCEPTION` on each order and records a reason obs linked to the order encounter. Returns HTTP 204 on success.

### `GET /labResults`

| Parameter | Type | Notes |
|---|---|---|
| `patient` | UUID | |
| `labTest` | UUID | Walks concept set members recursively |
| `category` | UUID | Walks concept set members recursively |
| `onOrAfter`, `onOrBefore` | `yyyy-MM-dd` | |
| `status` | `Obs.Status`, repeatable | e.g. `status=FINAL&status=AMENDED`. Omit for any status |
| `sortBy` | `field-DIRECTION` | Defaults to `obsDatetime-DESC, obsId-DESC` |

If neither `labTest` nor `category` is supplied, uses `labResultCategoriesConceptSet` to find all result concept leaves.

### `GET /config`

Returns serialized `PihAppsConfig` as JSON. Uses custom representation syntax. Every page fetches this at load time; the custom `v` representation controls which fields are included. Key sub-representations:

- `labOrderConfig.availableLabTestsByCategory` — categories + tests for order/filter dropdowns
- `labOrderConfig.orderFulfillmentStatusOptions` — display labels for status filter dropdowns
- `labOrderConfig.specimenCollectionEncounterType`, `specimenCollectionEncounterRole` — used when creating specimen encounters
- `labOrderConfig.collectResultComments` — boolean; toggles comment field in results form

### `GET /encounterFulfillingOrders/{encounterUuid}`
### `POST /encounterFulfillingOrders`

CRUD resource for `EncounterFulfillingOrders`. POST creates a specimen collection encounter linked to the specified orders. The `save()` implementation delegates to `PihAppsService.saveEncounterFulfillingOrders()`.

---

## Frontend Architecture

All pages follow the same pattern: the Groovy page controller injects minimal server-side state (patient wrapper, session location), and all data is fetched at runtime via REST calls in JavaScript.

### Shared JavaScript utilities

- `pagingDataTable.js` — wraps DataTables with a custom paging model; used on all tabular order/results pages
- `patientUtils.js` — helpers for extracting preferred identifier, computing order status display values
- `dateUtils.js` — locale-aware date formatting using moment.js
- `formHelper.js` — used by specimen collection and results forms to build OpenMRS encounter/obs payloads
- `labs/labResultFields.js` — `PihAppsLabResultFields.render()` draws the result fields of one order (reference ranges,
  multiple answers, field dependency rules), and the obs group editors and renderers. Used by `recordLabResults.gsp`,
  `labResultsByLabId.gsp` and `patientLabResults.gsp`

### Extension points on `labOrderList.gsp`

| Extension point | `extensionParams` | Purpose |
|---|---|---|
| `org.openmrs.module.pihapps.labOrderList.patientGroupActions` | `iconClass`, `jsFunction`, `visibleForOrderStatuses` | An action icon on each patient row. `jsFunction(patientWithOrders, extensionParams)` is called on click. With `visibleForOrderStatuses` (a list of `AWAITING`, `COLLECTED`, `AWAITING_VALIDATION`, `COMPLETED`, `NOT_PERFORMED`, `EXPIRED`, `CANCELED`, `ORPHANED`), the icon only shows on rows with at least one order in one of those statuses |
| `org.openmrs.module.pihapps.labOrderList.orderBadges` | `jsFunction` | Badges beside order statuses. `jsFunction(orders, extensionParams)` returns, or resolves to, a map from order uuid to `{text, cssClass, title, showOnPatientRow}`. Patient rows show the distinct badges of their orders, except those with `showOnPatientRow: false` |

### Extension points for results recorded as obs groups

| Extension point | `extensionParams` | Purpose |
|---|---|---|
| `org.openmrs.module.pihapps.labResults.resultRenderers` | `concept`, `jsFunction` | Shows the result of `concept`, a single obs or an obs group such as the organisms a culture isolated and their antibiotic susceptibility, as one row. `jsFunction(obs, extensionParams)` returns, or resolves to, the html or element to show as its result. `obs` is loaded the same way everywhere (`PihAppsLabResultFields.renderResult`): uuid, concept, values, status, order and, for a group, its members at every level, so the renderer needs nothing else. Used by the patient lab results page, which asks `GET /labResults` for a group rather than its members (`renderedConcept`), and by the validate view of `labResultsByLabId.page` |
| `org.openmrs.module.pihapps.labResults.resultEditors` | `concept`, `jsFunction` | Enters the result of `concept` on both results forms (the single order form and `labResultsByLabId.page`), when `concept` is the ordered test or a direct member of the ordered panel; an ordered concept with an editor is entered as one result, even if it has set members. `jsFunction(context, extensionParams)` returns, or resolves to, an editor `{element, hasValue(), isChanged(), clear(), getObs()}`; `context.obs` is the existing result, loaded as for renderers, or null. The editor saves nothing: for a changed editor, the form sends `getObs()` (a single obs or a group, as new obs as the obs resource accepts them and without the uuids of existing obs, which the server rejects; or null to remove the result) with the order's other results, in one request (`EncounterFulfillingOrders.editorResults`). The server replaces the order's existing result of the concept, voiding it with any members, links the new obs to the order and gives them the status of the order's other new results; a result replacing a `FINAL` or `AMENDED` one is `AMENDED`, with the replaced one as its previous version. An editor of a result recorded as an obs group needs a renderer of the same concept too: without one, the validate view and the patient lab results page do not show the group. The context is described in `labs/labResultFields.js` |

pihapps does not know how such a result is structured: the implementation's script and its own service define it.

The functions are looked up on `window`, so the implementation must load the script that defines them, for example as
a global resource.

For a step-by-step guide with a worked example (Rwanda EMR's antimicrobial susceptibility) and screenshots, see
[Custom lab result renderers and editors](lab-result-renderers-and-editors.md).

### Page interactions

**labOrders.gsp** — On load, fetches `/config` for display options and populates filter dropdowns, then loads `/labOrder` with patient filter. Filter changes trigger a table reload. Discontinue action posts a DISCONTINUE order action to the core `/encounter` endpoint.

**labOrderList.gsp** — More complex. Three sections toggled in/out: the order table (`#view-orders-section`), specimen encounter edit (`#edit-specimen-encounter-section`), and results entry (`#record-lab-results-section`). Each section contains an included fragment whose JavaScript function (`initializeSpecimenCollectionForm`, `initializeLabResultsForm`, `initializeOrderNotFulfilledForm`) is called with the relevant data and a callback to refresh the table on save.

**labPatientReception.gsp** — Loads `/labOrder` with patient + `AWAITING_FULFILLMENT` status. Checkboxes select orders; the specimen collection fragment is initialized with the selected orders when the user proceeds.

**labResultsByLabId.gsp** — Opened from the lab order list for a patient: by the `pihappsLabEnterResults` patient
action, and in validate mode by the built-in validate action. Loads every collected order of the patient that is not
completed (in validate mode, every order awaiting validation) and groups them by Lab ID (the order's accession
number), STAT first and then the oldest. The page shows one Lab ID: the `labId` parameter, or the first; when there are
several, a row of choices at the top switches between them. The validate action on an order opens its Lab ID. A Lab ID
shows its specimen collection encounter, or each of them if the same Lab ID was recorded for more than one, with a
section per lab test category. Orders without a Lab ID are grouped by specimen collection encounter. In enter mode, only the tests the user changed are saved, so
tests on hold or already submitted are left as they are; one result date applies to the tests completed, and each
specimen collection encounter with changes is saved in turn through `POST /encounterFulfillingOrders`, with its obs
group results; if one fails, those already saved are marked as saved and left out when saving again. At most 100
orders are loaded, with a note when the patient has more. In validate mode, results are read only, and the selected orders are
validated or returned for correction together. Unlike the single order form (`recordLabResults.gsp`), it does not
edit completed orders.

**patientLabResults.gsp** — Loads `/labResults` for the patient. Clicking a result value calls `initializeLabTrends()` which loads Chart.js with historical data for that concept.

### `renderLabOrdersByCategory.js`

Used only in HTMLFormEntry contexts (`<pihLabOrder>` tag). Renders the category/test checkbox UI and generates hidden form fields for the HTMLFormEntry order widget. Handles:
- Collapsible category sections
- Panel tooltips showing component tests
- Urgency toggle (ROUTINE ↔ STAT) per test
- Pre-population from existing orders in edit mode (generates DISCONTINUE actions for removed orders)
- Order reason dropdowns per configured test

---

## Service Layer

`PihAppsService` (interface in api) is implemented in the api module. Key methods:

```java
OrderSearchResult getOrders(OrderSearchCriteria criteria)
PatientWithOrdersSearchResult getPatientsWithOrders(OrderSearchCriteria criteria)
EncounterFulfillingOrders saveEncounterFulfillingOrders(EncounterFulfillingOrders efs)
EncounterFulfillingOrders getEncounterFulfillingOrders(String encounterUuid)
Encounter getFulfillerEncounterForOrder(Order order)
Obs getReasonOrderNotFulfilled(Order order)
void markOrdersAsNotFulfilled(List<Order> orders, Concept reason)
Set<User> getLabResultEditors(Order order)
boolean canValidateLabResults(Order order, User user)
void validateLabResults(List<Order> orders, String comment)
void returnLabResultsForCorrection(List<Order> orders, String reason)
ObsSearchResult getObs(ObsSearchCriteria criteria)
```

`OrderSearchCriteria` fields map directly to the REST parameters above. `startIndex`/`limit` are passed through for database-level pagination; `sortCriteria` is a list of `SortCriteria(field, ASC|DESC)`.

---

## HTMLFormEntry Integration

The `<pihLabOrder>` tag in HTML forms uses the standard OpenMRS `OrderTagHandler` extension point. `LabOrderTagHandler` configures defaults (OUTPATIENT care setting, ROUTINE/STAT urgency options) and delegates to `LabOrderWidget` for rendering.

`LabOrderWidget.generateHtml()` serializes the full category/test/reason configuration into JavaScript variables that `renderLabOrdersByCategory.js` reads to build the UI. The generated hidden inputs follow HTMLFormEntry's order widget naming conventions and are processed server-side by the standard order form submission handler.

---

## Extended REST Resources

Two custom resource wrappers add fields not available in core representations:

**`OrderWithFulfillerDetailsResource`** — Adds `fulfillerEncounter` (the specimen collection encounter linked to this order) and `reasonOrderNotFulfilled` (the not-performed reason obs) to the default order representation. This allows the order list pages to show specimen date links and not-performed reason links without additional round trips.

**`ExtendedConceptResource`** — Adds two properties to the concept representation:

- `displayStringForLab` — returns the concept's best short name via `PihAppsUtils.getBestShortName()`, providing a compact label for use in lab UIs.
- `multipleAnswer` — boolean; `true` when the concept appears in `LabOrderConfig.getMultipleAnswerConcepts()`. This flag travels with every concept in REST responses and is read by the results entry form, the results display page, and the trends fragment to switch between single- and multi-value behaviour.

---

## Data Flow: Specimen Collection

1. User selects one or more orders in `labPatientReception.gsp` or `labPatientList.gsp`
2. Frontend calls `initializeSpecimenCollectionForm({ patientUuid, orders, encounter, pihAppsConfig, onSuccessFunction })`
3. Form builds an encounter payload with:
   - `encounterType`: `specimenCollectionEncounterType`
   - `encounterRole`: `specimenCollectionEncounterRole`
   - Obs for: lab identifier (`labIdentifierConcept`), test location (`testLocationQuestion`), estimated collection date if applicable, specimen received date, test order number
4. If creating a new encounter, POSTs to core `/ws/rest/v1/encounter`
5. Then POSTs to `/ws/rest/v1/encounterFulfillingOrders` with `{ encounter: uuid, orders: [uuid, ...] }`, which:
   - Sets `fulfillerStatus = RECEIVED` on each order
   - Persists the encounter↔orders association in `EncounterFulfillingOrders`

## Data Flow: Results Entry

1. User clicks pencil icon on an order in `labOrderList.gsp`
2. Frontend calls `initializeLabResultsForm({ order, pihAppsConfig, onSuccessFunction })`
3. Requires `order.fulfillerEncounter` to be non-null (specimen must be collected first)
4. Fetches existing obs from the fulfiller encounter
5. User enters result values; form validates ranges if `allowDecimal` / reference range is set
6. On save, PATCHes or POSTs obs on the fulfiller encounter:
   - Sets `fulfillerStatus = COMPLETED` on the order or, when validation is required, leaves it `IN_PROGRESS` with
     `RESULTS_SUBMITTED` recorded and its new results `PRELIMINARY`
   - Records `specimenReceivedDateQuestion` and `resultsDateQuestion` obs
   - Optionally records `comment` on the obs if `collectResultComments = true`

### Multiple-answer concepts

When the test concept's `multipleAnswer` flag is `true`, `recordLabResults.gsp` renders a dynamic row list instead of a single widget:

- Existing obs are loaded via `FormHelper.getInitialObsValues()`, sorted by the numeric suffix in their `formNamespaceAndPath` to reconstruct original entry order.
- Each row passes `initialObsUuid` to `FormHelper.createObsWidget()` so the correct existing obs is pre-filled.
- The **Add another result** button appends a new empty row. New rows receive a `pathIndex` (next integer after the highest existing index), which is appended to `data-form-path` (`/conceptUuid/N`) so `constructEncounterPayload` builds a correctly indexed `formNamespaceAndPath`.
- Removing a row clears its `result-value-field` before removing the element from the DOM. The cleared widget field remains in `FormHelper.obsWidgetFields` (a plain array, not a live DOM query), so `constructEncounterPayload` still sees `obsUuid && !value` and sets `voided: true` on the obs.
- For **coded** multi-value concepts, a `syncOptions` function fires after every select change, row addition, and row removal. It disables and hides any option in a row's dropdown that is already selected in another row, and restores it if that row is cleared or removed. This prevents two rows from submitting the same coded answer.

### `FormHelper` multi-value methods

| Method | Purpose |
|---|---|
| `getInitialObsValues(conceptUuid)` | Returns all initial obs for a concept, sorted by `formNamespaceAndPath` index suffix |
| `getNextPathIndex(conceptUuid)` | Returns `max(existing path indices) + 1`, or `0` if none have an index suffix |
| `pathIndex(formNamespaceAndPath)` | Extracts the numeric suffix from a path; returns `-1` if absent |

## Data Flow: Results Display

Two pages display recorded lab results for a patient: `patientLabResults.gsp` (tabular history) and `patientLabTrends.gsp` (chart + table for a single test).

Both pages include `multipleAnswer` in their concept representation and `formNamespaceAndPath` plus `encounter:(uuid)` in their obs representation so that multi-value grouping and ordering can be applied after the data is fetched.

### `patientLabResults.gsp`

Each observation is rendered as its own row by `PagingDataTable`. For multiple-answer concepts this means several rows will appear for the same test and date — one per recorded value — exactly as returned by the REST endpoint. No collapsing or post-processing is applied.

### `patientLabTrends.gsp`

Same as above: each observation gets its own row in the tabular history. Additionally, the chart-building block skips any obs whose `concept.multipleAnswer` is `true` — plotting multiple numeric values per date point on a single line chart is not meaningful, so those concepts are display-only in table form.
