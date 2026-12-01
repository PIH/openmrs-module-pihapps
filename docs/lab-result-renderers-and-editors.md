# Custom lab result renderers and editors

Most lab results fit the standard results fields: one obs per test, entered as a number, text, coded answer, date or
boolean. Some results do not fit. A culture's antimicrobial susceptibility, for example, records several organisms, and for
each organism several antibiotics with an S, I or R interpretation. Results like this are best stored as one obs group.

pihapps lets an implementation take over the entry and display of one result concept with its own JavaScript, through
two extension points:

| Extension point | Used on | Your function |
|---|---|---|
| `org.openmrs.module.pihapps.labResults.resultEditors` | The single order results form, and the results entry form by Lab ID (`labResultsByLabId`) | `jsFunction(context, extensionParams)` returns (or resolves to) an editor |
| `org.openmrs.module.pihapps.labResults.resultRenderers` | The patient lab results page (`patientLabResults`), and the validate view of `labResultsByLabId` | `jsFunction(obs, extensionParams)` returns (or resolves to) html or an element |

pihapps still handles everything else: it saves, validates, versions and voids the result together with the order's
other results. Your code only decides what the result looks like and which obs it is made of.

This guide explains how to add a renderer and an editor, using the Rwanda EMR bacteriology exams as the worked
example. For the exact contract of each extension point, see the
[technical reference](labs-technical.md#extension-points-for-results-recorded-as-obs-groups) and the header comment
of `omod/src/main/webapp/resources/scripts/labs/labResultFields.js`.

---

## The example: antimicrobial susceptibility in Rwanda EMR

Each bacteriology exam (Urines, CSF, Blood culture, ...) is a panel, a `LabSet` concept. Its members are the tests that
apply to that specimen:

```
Urines                                   LabSet   (the ordered concept)
  Wet mount findings                     ConvSet  -> nested panel of text tests (WBC, RBC, ...)
  Gram stain findings                    ConvSet  -> nested panel of text tests
  Culture                                Coded    -> No organism isolated / ... / Organism isolated
  Antimicrobial susceptibility           ConvSet  -> entered and shown by the custom editor and renderer
```

All members except the last are entered with the standard fields. The antimicrobial susceptibility is stored as one obs
group with this structure:

```
Antimicrobial susceptibility                    (group, linked to the order)
  Isolated organism susceptibility              (group, one per organism, up to 3)
    Isolated organism                           (coded: E. coli, K. pneumoniae, ...)
    Antibiotic susceptibility result            (group, one per antibiotic tested)
      Antibiotic tested                         (coded)
      Susceptibility interpretation             (coded: Sensitive / Intermediate / Resistant)
```

### What it looks like

These images were rendered from the real `labResultFields.js` and `bacteriology.js`, using the real page and widget
CSS and mock concepts and obs. They were not taken from a running server.

**Entering results.** The susceptibility row of the Urines exam shows an *Enter* button and a summary per organism.
The standard fields render the other members:

![Results entry form with the susceptibility editor row](images/lab-result-extensions/bacteriology-entry.png)

**The editor's dialog.** Opened by *Enter*. You choose up to three organisms, then record S/I/R for each antibiotic
tested. Nothing is saved when *Done* is clicked: the form saves the result together with the order's other results.

![Susceptibility entry dialog](images/lab-result-extensions/bacteriology-editor-dialog.png)

**Reacting to other fields.** The editor can read the order's other result fields. Here the row is hidden until the
culture is *Organism isolated*, and a warning is shown if a susceptibility exists but the culture says otherwise:

![Warning when the culture contradicts the susceptibility](images/lab-result-extensions/bacteriology-entry-culture-warning.png)

**Showing results.** On the patient lab results page, and when validating, the renderer turns the obs group into one
table: one row per antibiotic and one column per organism:

![Susceptibility rendered on the patient lab results page](images/lab-result-extensions/bacteriology-renderer.png)

### Where the example code lives

| Piece | Location |
|---|---|
| Concepts (exams, members, organisms, antibiotics, interpretations) | [openmrs-distro-rwandaemr `concepts/bacteriology.csv`](https://github.com/PIH/openmrs-distro-rwandaemr/blob/master/rwandaemr-content/backend_configuration/concepts/bacteriology.csv) |
| Extension registration | [openmrs-distro-rwandaemr `appframework/pihapps/labResults_extension.json`](https://github.com/PIH/openmrs-distro-rwandaemr/blob/master/rwandaemr-content/backend_configuration/appframework/pihapps/labResults_extension.json) |
| Editor and renderer (`rwandaBacteriologyEditor`, `rwandaRenderSusceptibility`) | [openmrs-module-rwandaemr `scripts/labs/bacteriology.js`](https://github.com/PIH/openmrs-module-rwandaemr/blob/master/omod/src/main/webapp/resources/scripts/labs/bacteriology.js) and `styles/labs/bacteriology.css` |
| Loading the script and CSS on every page | openmrs-module-rwandaemr `config/GlobalResourceSetup.java` |
| Lists of organisms, antibiotics and interpretations, and translated messages for the widget | openmrs-module-rwandaemr `rest/BacteriologyRestController.java` (`GET /ws/rest/v1/rwandaemr/lab/bacteriology/config`) |
| Reading the group back for other uses (printing results) | openmrs-module-rwandaemr `labs/BacteriologyService.java` (`GET /ws/rest/v1/rwandaemr/lab/bacteriology?order=...`) |

---

## How it fits together

```mermaid
sequenceDiagram
    participant Form as pihapps results form
    participant Fields as PihAppsLabResultFields
    participant Editor as your jsFunction (editor)
    participant Server as pihapps server

    Form->>Fields: render(order, orderable, resultEditors)
    Fields->>Fields: for the member concept with an editor extension:<br/>load its existing obs (members at every level)
    Fields->>Editor: jsFunction(context incl. obs, extensionParams)
    Editor-->>Fields: { element, hasValue, isChanged, clear, getObs }
    Fields->>Form: element shown as the row's result
    Note over Editor: user edits, editor calls context.onChange()
    Form->>Server: save: standard results + getObs() of changed editors (one request)
    Server->>Server: void existing result of the concept (with members),<br/>link new obs to the order, set status
```

---

## Step by step

### 1. Model the concepts

- The concept the editor takes over must be **the ordered test itself, or a direct member of the ordered panel**.
  Deeper members are not supported.
- If that concept has set members (as `Antimicrobial susceptibility` does), pihapps does **not** render it as a nested
  panel. A concept with an editor is always entered as one result.
- The obs group is up to you. Renderers and editors receive the group with members at every level, up to four levels
  deep (`PihAppsLabResultFields.resultRep`). Keep your structure within that depth.

### 2. Register the extensions

Both extensions use `extensionParams.concept` (the result concept's uuid) and `extensionParams.jsFunction` (the name of a
global function). From Rwanda's `appframework/pihapps/labResults_extension.json`:

```json
[
  {
    "id": "rwandaemr.lab.susceptibilityRenderer",
    "extensionPointId": "org.openmrs.module.pihapps.labResults.resultRenderers",
    "type": "link",
    "label": "Antimicrobial susceptibility",
    "order": 10,
    "extensionParams": {
      "concept": "6f65e869-9395-5c8b-8a65-05ad3e19bcb4",
      "jsFunction": "rwandaRenderSusceptibility"
    }
  },
  {
    "id": "rwandaemr.lab.susceptibilityEditor",
    "extensionPointId": "org.openmrs.module.pihapps.labResults.resultEditors",
    "type": "link",
    "label": "Antimicrobial susceptibility",
    "order": 10,
    "extensionParams": {
      "concept": "6f65e869-9395-5c8b-8a65-05ad3e19bcb4",
      "jsFunction": "rwandaBacteriologyEditor"
    }
  }
]
```

The pages read these extensions for the current user, so `requiredPrivilege` works as usual. The whole
`extensionParams` object is passed to your function, so you can add your own parameters as well.

**Register a renderer whenever you register an editor for an obs group.** Without a renderer, the validate view and the
patient lab results page do not show the group.

### 3. Load your JavaScript on the lab pages

The function named by `jsFunction` must be defined on `window` before the page renders results. If it is missing, the
extension is skipped and a warning is written to the console. Load it on the lab pages with a global resource include.
Rwanda does this in `GlobalResourceSetup`, which adds `scripts/labs/bacteriology.js` and `styles/labs/bacteriology.css`
to every page through a `GlobalResourceIncluder`. A distribution can do the same by putting files in
`configuration/globalresources/scripts` and `configuration/globalresources/styles`, if its module loads that folder (as
rwandaemr's does).

### 4. Write the renderer

```js
function rwandaRenderSusceptibility(obsGroup, extensionParams) {
    return RwandaBacteriology.loadConfig(jq).then(config => {
        const bacteriology = new RwandaBacteriology(jq, config);
        return bacteriology.susceptibilityTable(bacteriology.fromObsGroup(obsGroup));
    });
}
```

- `obs` contains `uuid`, `concept`, the values (`value`, `valueCoded`, ...), `status`, `order` and, for a group,
  `groupMembers` at every level. The renderer should need nothing else.
- Return html, a DOM element or jQuery object, or a promise of any of these.
- The same function is used on the patient lab results page and the validate view, so do not assume either page.

### 5. Write the editor

The editor function receives a `context` and returns (or resolves to) an editor object:

```js
function rwandaBacteriologyEditor(context, extensionParams) {
    // context: { jq, order, concept, orderable, obs, container, idPrefix, onChange }
    return RwandaBacteriology.loadConfig(context.jq).then(config => {
        const bacteriology = new RwandaBacteriology(context.jq, config);
        const initial = context.obs ? bacteriology.fromObsGroup(context.obs) : [];
        let isolates = initial;
        // ... build the button, summary and dialog; on change: isolates = ...; context.onChange();
        return {
            element: element,                                    // shown as the row's result
            hasValue: () => isolates.length > 0,                 // whether the test has a result
            isChanged: () => !RwandaBacteriology.sameIsolates(initial, isolates),
            clear: () => { /* e.g. when the test is marked not performed */ },
            getObs: () => bacteriology.toObsGroup(isolates)     // new obs, or null to remove the result
        };
    });
}
```

| `context` field | Meaning |
|---|---|
| `jq` | jQuery |
| `order` | The order, with its `fulfillerEncounter` |
| `concept` | The result concept (the one in `extensionParams.concept`) |
| `orderable` | The ordered concept, e.g. the Urines panel |
| `obs` | The order's existing result for the concept, loaded as for renderers, or `null` |
| `container` | The element that holds the order's result rows. Each row is a `.result-row[data-concept-uuid=...]` |
| `idPrefix` | A prefix for element ids that is unique among the orders on the page |
| `onChange` | Call this whenever the editor's value changes, so the form knows the order has unsaved changes |

What `getObs()` must return:

- A **new** obs in the format the obs REST resource accepts, either `{ concept, value }` or
  `{ concept, groupMembers: [{ concept, valueCoded, groupMembers: [...] }] }`. Do not include the `uuid` of any existing
  obs: the server rejects them. Rwanda's `toObsGroup` always builds a fresh tree.
- Or `null`, to remove the result.

What the form and server do with it:

- `getObs()` is only called when `isChanged()` is true. The result is sent in the same request as the order's other
  results (`EncounterFulfillingOrders.editorResults`).
- The server voids the order's existing result for the concept, including its members. It links the new obs and its
  members to the order and gives them the same status as the order's other new results: `PRELIMINARY` while they await
  validation. A result that replaces a `FINAL` one becomes `AMENDED`, with the replaced obs as its previous version.
- The editor itself never saves anything.

Reacting to other fields: `context.container` holds the order's other rows, so the editor can read and listen to them.
Rwanda's editor watches the Culture field:

```js
const row = context.container.find('.result-row[data-concept-uuid="' + context.concept.uuid + '"]');
const cultureField = context.container.find('.result-row[data-concept-uuid="' + cultureUuid + '"] .result-value-field');
const applyCulture = () => {
    const isolated = cultureField.val() === organismIsolatedUuid;
    row.toggle(isolated || isolates.length > 0);
    warning.toggle(!isolated && isolates.length > 0);
};
cultureField.on("change", applyCulture);
```

### 6. Reading the results elsewhere

Other consumers, such as printed reports, exports and data warehouses, see the obs group as ordinary obs linked to the
order. If they need it in a simpler form, provide your own endpoint. Rwanda's `BacteriologyService` and
`GET /ws/rest/v1/rwandaemr/lab/bacteriology?order=...` return `{ isolates: [{ organism, results: [{ antibiotic,
interpretation, code }] }] }` for each order. The print action of the lab order list uses this endpoint.

---

## Checklist

- [ ] The result concept is the ordered test or a direct member of the ordered panel
- [ ] The obs structure fits within four levels of `groupMembers`
- [ ] Both a `resultEditors` and a `resultRenderers` extension are registered for the concept
- [ ] The script defining both functions is loaded on the lab pages, as globals on `window`
- [ ] The editor calls `context.onChange()` when its value changes
- [ ] `getObs()` returns new obs without existing uuids, or `null` to remove the result
- [ ] `clear()` empties the editor, which the form uses when the test is marked not performed
- [ ] The editor handles an existing `context.obs` whose answers are no longer configured (Rwanda's `fromObsGroup` keeps
      them so that editing does not drop them)
