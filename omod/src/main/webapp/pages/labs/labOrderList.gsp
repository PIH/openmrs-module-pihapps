<%
    ui.decorateWith("appui", "standardEmrPage")
    ui.includeJavascript("uicommons", "datatables/jquery.dataTables.min.js")
    ui.includeJavascript("uicommons", "moment-with-locales.min.js")
    ui.includeJavascript("pihapps", "pagingDataTable.js")
    ui.includeJavascript("pihapps", "patientUtils.js")
    ui.includeJavascript("pihapps", "specimenCollection.js")
    ui.includeJavascript("pihapps", "dateUtils.js")
    ui.includeJavascript("pihapps", "labs/labResultActions.js")
    ui.includeCss("pihapps", "labs/labs.css")

    def now = new Date()
    def orderLabsPage = ui.pageLink("coreapps", "findpatient/findPatient", ["app": "pih.app.labs.ordering"])
    def visitLocationUuid = visitLocationForSessionLocation ? visitLocationForSessionLocation.uuid : ""
%>

<script type="text/javascript">
    const breadcrumbs = [
        { icon: "icon-home", link: '/' + OPENMRS_CONTEXT_PATH + '/index.htm' },
        { label: "${ ui.encodeJavaScript(ui.message("pihapps.labOrderList")) }" , link: '${ui.pageLink("pihapps", "labs/labOrderList")}'}
    ];

    const visitLocationUuid = '${ visitLocationUuid }';
    const visitLocationName = '${ visitLocationForSessionLocation ? ui.encodeJavaScript(visitLocationForSessionLocation.name) : "" }';
    const patientGroupActionExtensions = ${ ui.toJson(patientGroupActionExtensions) };
    const orderBadgeExtensions = ${ ui.toJson(orderBadgeExtensions) };
    const canValidateResults = ${ canValidateResults ? "true" : "false" };

    const patientRep = "(uuid,display,person:(display,gender,birthdate,birthdateEstimated),identifiers:(identifier,preferred,identifierType:(uuid,display,auditInfo:(dateCreated))))";
    const conceptRep = "(id,uuid,allowDecimal,display,displayStringForLab)";
    const orderRep = "id,uuid,display,orderNumber,dateActivated,scheduledDate,dateStopped,autoExpireDate,fulfillerStatus,labResultValidation,orderType:(id,uuid,display,name),encounter:(id,uuid,display,encounterDatetime),careSetting:(uuid,name,careSettingType,display),accessionNumber,urgency,action,patient:" + patientRep + ",concept:" + conceptRep

    const labOrderConfigRep = "(labTestOrderType:(uuid),availableLabTestsByCategory:(category:" + conceptRep + ",labTests:" + conceptRep + "),orderStatusOptions:(status,display),fulfillerStatusOptions:(status,display),orderFulfillmentStatusOptions:(status,display)," + PihAppsSpecimenCollection.getConfigRep() + ",resultsDateQuestion:(uuid,datatype:(name)),reasonTestNotPerformedQuestion:(uuid,datatype:(name),answers:(uuid,display)),collectResultComments,requireResultValidation,defaultOrderedFromLookbackDays)";
    const pihAppsConfigRep = "dateFormat,dateTimeFormat,primaryIdentifierType:(uuid),labOrderConfig:" + labOrderConfigRep;

    PihAppsDateUtils.setMomentLocale(moment, window.sessionContext?.locale);

    const pagingDataTable = new PagingDataTable(jq);
    const patientPagingDataTable = new PagingDataTable(jq);
    const patientOrderRep = "id,uuid,orderNumber,dateActivated,dateStopped,autoExpireDate,orderer:(display),fulfillerStatus,labResultValidation,encounter:(id,uuid,display,encounterDatetime,location:(uuid,display)),fulfillerEncounter:(id,uuid,display,encounterDatetime),accessionNumber,urgency,action,patient:" + patientRep + ",concept:(id,uuid,allowDecimal,display,displayStringForLab)";
    const patientUtils = new PihAppsPatientUtils(jq);

    const specimenCollection = new PihAppsSpecimenCollection({
        openForm: () => openEncounterEdit(),
        closeForm: () => closeEncounterEdit(),
        loadErrorMessage: "${ ui.encodeJavaScript(ui.message("pihapps.specimenCollectionLoadErrorMessage")) }"
    });

    const viewSpecimenEncounter = function(encounterUuid) {
        showSpecimenCollectionLoading();
        openEncounterEdit();
        jq.get(openmrsContextPath + "/ws/rest/v1/pihapps/config?v=custom:(" + pihAppsConfigRep + ")", function(pihAppsConfig) {
            specimenCollection.edit({
                encounterUuid: encounterUuid,
                orderRep: orderRep,
                patientRep: patientRep,
                pihAppsConfig: pihAppsConfig,
                onSuccess: () => pagingDataTable.updateTable()
            });
        });
    };

    const viewOrderNotPerformed = function(orderUuid) {
        const rep = orderRep + ",reasonOrderNotFulfilled:(uuid,concept:" + conceptRep + ",valueCoded:" + conceptRep + ")";
        showOrderNotFulfilledLoading();
        openReasonNotPerformed();
        jq.get(openmrsContextPath + "/ws/rest/v1/pihapps/config?v=custom:(" + pihAppsConfigRep + ")", function(pihAppsConfig) {
            jq.get(openmrsContextPath + "/ws/rest/v1/order/" + orderUuid + "?v=custom:(" + rep + ")", function (order) {
                initializeOrderNotFulfilledForm({
                    orders: [order],
                    reason: order.reasonOrderNotFulfilled,
                    pihAppsConfig: pihAppsConfig,
                    onSuccessFunction: () => { closeReasonNotPerformed(); pagingDataTable.updateTable(); }
                });
            });
        });
    }

    const markNotPerformed = function(patient, orders) {
        showOrderNotFulfilledLoading();
        openReasonNotPerformed();
        jq.get(openmrsContextPath + "/ws/rest/v1/pihapps/config?v=custom:(" + pihAppsConfigRep + ")", function(pihAppsConfig) {
            initializeOrderNotFulfilledForm({
                orders: orders,
                pihAppsConfig: pihAppsConfig,
                onSuccessFunction: () => {
                    closeReasonNotPerformed();
                    if (jq("#group-by-patient-btn").hasClass("active")) {
                        patientPagingDataTable.updateTable();
                    } else {
                        pagingDataTable.updateTable();
                    }
                }
            });
        });
    };

    const collectSpecimen = function(patient, orders, selectedOrderUuids) {
        showSpecimenCollectionLoading();
        openEncounterEdit();
        jq.get(openmrsContextPath + "/ws/rest/v1/pihapps/config?v=custom:(" + pihAppsConfigRep + ")", function(pihAppsConfig) {
            specimenCollection.collect({
                patientUuid: patient.uuid,
                orders: orders,
                selectedOrderUuids: selectedOrderUuids,
                pihAppsConfig: pihAppsConfig,
                onSuccess: () => {
                    if (jq("#group-by-patient-btn").hasClass("active")) {
                        patientPagingDataTable.updateTable();
                    } else {
                        pagingDataTable.updateTable();
                    }
                }
            });
        });
    };

    const openSection = function(selector) {
        jq("#view-orders-section").hide();
        jq(selector).show();
    }

    const closeSection = function(selector) {
        jq(selector).hide();
        jq("#view-orders-section").show();
    }

    const openEncounterEdit = () => openSection("#edit-specimen-encounter-section");
    const closeEncounterEdit = () => closeSection("#edit-specimen-encounter-section");
    const openReasonNotPerformed = () => openSection("#edit-reason-not-performed-section");
    const closeReasonNotPerformed = () => closeSection("#edit-reason-not-performed-section");
    const openLabResults = () => openSection("#record-lab-results-section");
    const closeLabResults = () => closeSection("#record-lab-results-section");

    jq(document).ready(function() {

        // Read URL params for deep linking (e.g., Specimen Collection Queue)
        const urlParams = new URLSearchParams(window.location.search);
        const initialGrouping = urlParams.get('grouping');   // 'patient' or null
        const initialStatuses = urlParams.getAll('status').filter(s => s);   // e.g. ['AWAITING_FULFILLMENT', 'IN_FULFILLMENT'] or []

        jq.get(openmrsContextPath + "/ws/rest/v1/pihapps/config?v=custom:(" + pihAppsConfigRep + ")", function(pihAppsConfig) {

            const primaryIdentifierType = pihAppsConfig.primaryIdentifierType?.uuid ?? '';
            const dateUtils = new PihAppsDateUtils(moment, pihAppsConfig.dateFormat, pihAppsConfig.dateTimeFormat);
            const orderFulfillmentStatusOptions = pihAppsConfig.labOrderConfig.orderFulfillmentStatusOptions;

            const patientHeaderMessages = {
                gender: {
                    M: '${ ui.encodeJavaScript(ui.message("coreapps.gender.M")) }',
                    F: '${ ui.encodeJavaScript(ui.message("coreapps.gender.F")) }',
                    U: '${ ui.encodeJavaScript(ui.message("coreapps.gender.U")) }',
                    O: '${ ui.encodeJavaScript(ui.message("coreapps.gender.O")) }'
                },
                unknownGender: '${ ui.encodeJavaScript(ui.message("coreapps.gender.null")) }',
                ageYears: '${ ui.encodeJavaScript(ui.message("coreapps.ageYears")) }',
                ageMonths: '${ ui.encodeJavaScript(ui.message("coreapps.ageMonths")) }',
                ageDays: '${ ui.encodeJavaScript(ui.message("coreapps.ageDays")) }',
                unknownAge: '${ ui.encodeJavaScript(ui.message("coreapps.unknownAge")) }'
            };

            const setLabPatientHeader = (patient) => {
                jq(".lab-emr-id").text(patientUtils.getPreferredIdentifier(patient, primaryIdentifierType));
                jq(".lab-patient-name").text(patient.person.display);
                jq(".lab-patient-gender").text(patientUtils.formatGender(patient.person, patientHeaderMessages));
                jq(".lab-patient-age").text(patientUtils.formatAge(patient.person, patientHeaderMessages));
                jq(".lab-patient-birthdate").text(patientUtils.formatBirthdate(patient.person, dateUtils));
            };

            const defaultOrderedFrom = moment().subtract(pihAppsConfig.labOrderConfig.defaultOrderedFromLookbackDays, 'days');
            jq("#orderedFrom-filter-field").val(defaultOrderedFrom.format("YYYY-MM-DD"));
            jq("#orderedFrom-filter-display").val(defaultOrderedFrom.format("DD MMM YYYY"));

            // Column functions
            const getEmrId = (order) => { return patientUtils.getPreferredIdentifier(order.patient, primaryIdentifierType); };
            const getPatientName = (order) => { return order.patient.person.display; }
            const getOrderDate = (order) => { return dateUtils.formatAsDateWithoutTime(order.dateActivated); };
            const getOrderLocation = (order) => {return order.encounter.location?.display; }
            const getOrderNumber = (order) => { return order.orderNumber; }
            const getAccessionNumber = (order) => { return order.accessionNumber; }

            const getLabTest = function(order) {
                return (order.urgency === 'STAT' ? '<i class="fas fa-fw fa-exclamation" style="color: red;"></i>' : '') + order.concept.displayStringForLab;
            }

            const getSpecimenDate = function(order) {
                const fulfillerEncounter = order.fulfillerEncounter;
                if (!fulfillerEncounter) {
                    return "";
                }
                return dateUtils.formatAsDateWithoutTime(fulfillerEncounter.encounterDatetime);
            }

            // Single source of truth for per-order status — used by actions, aggregate, and group filtering.
            // RECEIVED is treated as equivalent to no fulfiller status (null is a no-op in core, so revert uses RECEIVED).
            const getOrderStatus = (order) => {
                if (order.dateStopped) return 'CANCELED';
                const awaiting = !order.fulfillerStatus || order.fulfillerStatus === 'RECEIVED';
                if (awaiting && order.autoExpireDate && moment(order.autoExpireDate).isBefore(new Date())) return 'EXPIRED';
                if (order.fulfillerStatus === 'EXCEPTION') return 'NOT_PERFORMED';
                if (order.fulfillerStatus === 'COMPLETED') return 'COMPLETED';
                if (order.fulfillerStatus === 'IN_PROGRESS' && order.labResultValidation?.eventType === 'RESULTS_SUBMITTED') return 'AWAITING_VALIDATION';
                if (order.fulfillerEncounter) return 'COLLECTED';
                if (!awaiting) return 'ORPHANED';
                return 'AWAITING';
            };

            // Results a validator has returned to the lab for correction, with the validator's comment as the title
            const getReturnedBadge = (order) => {
                if (order.fulfillerStatus !== 'IN_PROGRESS' || order.labResultValidation?.eventType !== 'RESULTS_RETURNED') return '';
                return jq("<span>").addClass("badge badge-warning lab-ext-badge")
                    .attr("title", order.labResultValidation.comment || "")
                    .text('${ ui.encodeJavaScript(ui.message("pihapps.orderFulfillmentEventType.RESULTS_RETURNED")) }')[0].outerHTML;
            };

            const getOrderFulfillmentStatus = (order) => {
                const statusDisplay = patientUtils.getOrderFulfillmentStatusOption(order, orderFulfillmentStatusOptions).display;
                const badges = getReturnedBadge(order) + '<span class="lab-ext-order-badges" data-order-uuid="' + order.uuid + '"></span>';
                if (getOrderStatus(order) === 'ORPHANED') {
                    return '<span class="orphaned-order-status" title="${ ui.message("pihapps.orphanedOrderWarning") }">'
                        + '<i class="fas fa-fw fa-exclamation-triangle"></i> ' + statusDisplay + '</span>' + badges;
                }
                return statusDisplay + badges;
            };

            // ---- Badges from extensions, such as payment status, shown beside the order status ----

            const orderBadges = {};  // order uuid -> badges from each extension

            const badgeHtml = (badge) => jq("<span>").addClass("badge lab-ext-badge " + (badge.cssClass || "badge-secondary"))
                .attr("title", badge.title || "").text(badge.text)[0].outerHTML;

            const renderOrderBadges = () => {
                jq(".lab-ext-order-badges").each(function() {
                    jq(this).html((orderBadges[jq(this).attr("data-order-uuid")] || []).map(badgeHtml).join(""));
                });
                jq(".lab-ext-patient-badges").each(function() {
                    const patientUuid = jq(this).attr("data-patient-uuid");
                    const patientWithOrders = patientPagingDataTable.getRowObjects().find(p => p.patient.uuid === patientUuid);
                    const shown = {};
                    (patientWithOrders?.orders || []).forEach(order => {
                        (orderBadges[order.uuid] || []).filter(b => b.showOnPatientRow !== false).forEach(b => { shown[b.text] = b; });
                    });
                    const returnedOrder = (patientWithOrders?.orders || []).find(order => getReturnedBadge(order));
                    jq(this).html((returnedOrder ? getReturnedBadge(returnedOrder) : "") + Object.values(shown).map(badgeHtml).join(""));
                });
            };

            const loadOrderBadges = (orders) => {
                renderOrderBadges();
                if (orders.length === 0) return;
                orderBadgeExtensions.forEach(ext => {
                    const fn = window[ext.extensionParams?.jsFunction];
                    if (typeof fn !== 'function') return;
                    // A synchronous throw becomes a rejection, so one bad extension can't stop the table's handlers attaching
                    new Promise(resolve => resolve(fn(orders, ext.extensionParams))).then(badges => {
                        orders.forEach(order => {
                            const others = (orderBadges[order.uuid] || []).filter(b => b.extensionId !== ext.id);
                            const badge = badges ? badges[order.uuid] : null;
                            orderBadges[order.uuid] = badge ? others.concat([{ ...badge, extensionId: ext.id }]) : others;
                        });
                        renderOrderBadges();
                    }).catch(error => console.warn("Unable to load badges from " + ext.id, error));
                });
            };

            const buildOrderActions = (order) => {
                const actions = jq("<span>").addClass("actions");
                const status = getOrderStatus(order);
                if (order.fulfillerEncounter) {
                    actions.append(
                        jq("<i>").addClass("fas fa-fw fa-vial lab-action-icon collect-specimen-action")
                            .attr({ "data-order-uuid": order.uuid, "title": "${ ui.message('pihapps.editSpecimenCollection') }" })
                    );
                    const resultsTitle = (status === 'COMPLETED' || status === 'AWAITING_VALIDATION')
                        ? "${ ui.message('pihapps.editResults') }"
                        : "${ ui.message('pihapps.recordResults') }";
                    actions.append(
                        jq("<i>").addClass("fas fa-fw fa-clipboard-list lab-action-icon enter-results-action")
                            .attr({ "data-order-uuid": order.uuid, "title": resultsTitle })
                    );
                    if (canValidateResults && status === 'AWAITING_VALIDATION') {
                        actions.append(validateResultsAction(order.patient.uuid, order.accessionNumber?.trim()));
                    }
                } else if (status === 'AWAITING' || status === 'ORPHANED') {
                    // An orphaned order can still be expired, in which case it can be marked not performed but not collected
                    if (PihAppsSpecimenCollection.isCollectable(order)) {
                        actions.append(
                            jq("<i>").addClass("fas fa-fw fa-vial lab-action-icon collect-specimen-action")
                                .attr({ "data-order-uuid": order.uuid, "title": "${ ui.message('pihapps.collectSpecimen') }" })
                        );
                    }
                    actions.append(
                        jq("<i>").addClass("fas fa-fw fa-ban lab-action-icon mark-not-performed-action")
                            .attr({ "data-order-uuid": order.uuid, "title": "${ ui.message('pihapps.markNotPerformed') }" })
                    );
                } else if (status === 'NOT_PERFORMED') {
                    actions.append(
                        jq("<i>").addClass("fas fa-fw fa-ban lab-action-icon mark-not-performed-action")
                            .attr({ "data-order-uuid": order.uuid, "title": "${ ui.message('pihapps.editNotPerformed') }" })
                    );
                }
                // CANCELED, EXPIRED, COMPLETED (no encounter) → no actions
                return actions;
            };

            const getActions = (order) => buildOrderActions(order).html();

            // Validating opens the page of the patient's results awaiting validation, so it is offered on each order,
            // where it opens the order's Lab ID, and on the patient row. Bound once, for every table, by the
            // document-level handler below.
            const validateResultsAction = (patientUuid, labId) => {
                return jq("<i>").addClass("fas fa-fw fa-check-double lab-action-icon validate-results-action")
                    .attr({ "data-patient-uuid": patientUuid, "data-lab-id": labId ?? "",
                        "title": "${ ui.encodeJavaScript(ui.message('pihapps.labResultsByLabId.validateResults')) }" });
            };
            jq(document).on("click", ".validate-results-action", (event) => {
                event.stopPropagation();
                const target = jq(event.currentTarget);
                const params = { patient: target.attr("data-patient-uuid"), mode: "validate" };
                if (target.attr("data-lab-id")) {
                    params.labId = target.attr("data-lab-id");
                }
                window.location.href = openmrsContextPath + "/pihapps/labs/labResultsByLabId.page?" + jq.param(params);
            });

            const getFilterParameterValues = function() {
                return {
                    "orderType": pihAppsConfig.labOrderConfig.labTestOrderType?.uuid,
                    "orderLocation": jq("#orderLocation-filter").val() || visitLocationUuid,
                    "patient": jq("#patient-filter-field").val(),
                    "labTest": jq("#testConcept-filter").val(),
                    "activatedOnOrAfter": jq("#orderedFrom-filter-field").val(),
                    "activatedOnOrBefore": jq("#orderedTo-filter-field").val(),
                    "accessionNumber": jq("#lab-id-filter").val(),
                    "orderFulfillmentStatus": jq(".orderFulfillmentStatus-checkbox:checked").map((i, el) => jq(el).val()).get(),
                    "sortBy": "dateActivated-desc"  // TODO: Sorting by dateActivated desc does not seem right, but doing this to match existing labWorkflow, but shouldn't this order by urgency and asc?
                }
            }

            const updateOrderFulfillmentStatusSummary = function() {
                const checked = jq(".orderFulfillmentStatus-checkbox:checked");
                const summary = checked.length === 0
                    ? "${ ui.encodeJavaScript(ui.message('pihapps.allStatuses')) }"
                    : checked.map((i, el) => jq(el).data("display")).get().join(", ");
                jq("#orderFulfillmentStatus-filter-summary").text(summary);
            }

            const refreshActiveTable = function() {
                const params = getFilterParameterValues();
                if (jq("#group-by-patient-btn").hasClass("active")) {
                    patientPagingDataTable.setParameters(params);
                    patientPagingDataTable.goToFirstPage();
                } else {
                    pagingDataTable.setParameters(params);
                    pagingDataTable.goToFirstPage();
                }
            }

            // The menu is appended to <body> (see below) so it can't be clipped or covered by
            // ancestor stacking/overflow rules from shared page-layout CSS outside this module's
            // control — the same technique jQuery UI's autocomplete widget already uses on this
            // page (it defaults to appendTo: "body"). Since it's no longer positioned relative to
            // its original wrapper, its screen position is computed from the toggle button instead.
            const positionOrderFulfillmentStatusMenu = function() {
                const toggle = jq("#orderFulfillmentStatus-filter-toggle");
                const offset = toggle.offset();
                jq("#orderFulfillmentStatus-filter-menu").css({
                    top: (offset.top + toggle.outerHeight()) + "px",
                    left: offset.left + "px",
                    minWidth: toggle.outerWidth() + "px"
                });
            }

            const orderTableUpdated = function() {
                loadOrderBadges(pagingDataTable.getRowObjects());
                jq(".enter-results-action").off("click").on("click", (event) => {
                    const orderUuid = jq(event.target).data().orderUuid;
                    const order = getOrderFromTable(orderUuid);
                    setLabPatientHeader(order.patient);
                    initializeLabResultsForm({
                        order: order,
                        pihAppsConfig: pihAppsConfig,
                        onSuccessFunction: () => {
                            closeLabResults();
                            pagingDataTable.updateTable();
                        },
                        onCancelFunction: () => {
                            closeLabResults();
                            closeReasonNotPerformed();
                        }
                    });
                    openLabResults();
                });
                jq(".collect-specimen-action").off("click").on("click", (event) => {
                    event.stopPropagation();
                    const orderUuid = jq(event.currentTarget).data().orderUuid;
                    const order = getOrderFromTable(orderUuid);
                    setLabPatientHeader(order.patient);
                    if (order.fulfillerEncounter) {
                        viewSpecimenEncounter(order.fulfillerEncounter.uuid);
                    } else {
                        collectSpecimen(order.patient, [order], [order.uuid]);
                    }
                });
                jq(".mark-not-performed-action").off("click").on("click", (event) => {
                    event.stopPropagation();
                    const orderUuid = jq(event.currentTarget).data().orderUuid;
                    const order = getOrderFromTable(orderUuid);
                    setLabPatientHeader(order.patient);
                    if (getOrderStatus(order) === 'NOT_PERFORMED') {
                        viewOrderNotPerformed(order.uuid);
                    } else {
                        markNotPerformed(order.patient, [order]);
                    }
                });
            }

            // ---- Patient grouping view ----

            const getAggregateStatus = (orders) => {
                if (!orders || orders.length === 0) return 'MIXED';
                const statuses = new Set(orders.map(o => getOrderStatus(o)));
                return statuses.size === 1 ? statuses.values().next().value : 'MIXED';
            };

            const getPatientColumn = (patientWithOrders) => {
                const emrId = patientUtils.getPreferredIdentifier(patientWithOrders.patient, primaryIdentifierType);
                return '<span data-patient-uuid="' + patientWithOrders.patient.uuid + '">' +
                    '<i class="fas fa-fw fa-caret-right expand-indicator mr-1"></i>' +
                    emrId + " — " + patientWithOrders.patient.person.display +
                    '</span>';
            };

            const getPatientOrdersSummary = (patientWithOrders) => {
                const count = patientWithOrders.orders.length;
                return count + " order" + (count !== 1 ? "s" : "");
            };

            const getAggregateStatusBadge = (patientWithOrders) => {
                const status = getAggregateStatus(patientWithOrders.orders);
                const labels = {
                    'AWAITING':      { cls: 'badge-warning',   key: '${ui.encodeJavaScript(ui.message("pihapps.allAwaiting"))}' },
                    'COLLECTED':     { cls: 'badge-info',      key: '${ui.encodeJavaScript(ui.message("pihapps.allCollected"))}' },
                    'COMPLETED':     { cls: 'badge-success',   key: '${ui.encodeJavaScript(ui.message("pihapps.allCompleted"))}' },
                    'AWAITING_VALIDATION': { cls: 'badge-primary', key: '${ui.encodeJavaScript(ui.message("pihapps.allAwaitingValidation"))}' },
                    'EXPIRED':       { cls: 'badge-dark',      key: '${ui.encodeJavaScript(ui.message("pihapps.allExpired"))}' },
                    'CANCELED':      { cls: 'badge-dark',      key: '${ui.encodeJavaScript(ui.message("pihapps.allCanceled"))}' },
                    'NOT_PERFORMED': { cls: 'badge-secondary', key: '${ui.encodeJavaScript(ui.message("pihapps.allNotPerformed"))}' },
                    'MIXED':         { cls: 'badge-secondary', key: '${ui.encodeJavaScript(ui.message("pihapps.mixedStatus"))}' }
                };
                const label = labels[status] || labels['MIXED'];
                return '<span class="badge ' + label.cls + '">' + label.key + '</span>'
                    + '<span class="lab-ext-patient-badges" data-patient-uuid="' + patientWithOrders.patient.uuid + '"></span>';
            };

            const getPatientGroupActions = (patientWithOrders) => {
                const actions = jq("<span>").addClass("patient-group-actions");
                const patientUuid = patientWithOrders.patient.uuid;
                const awaitingOrders = patientWithOrders.orders.filter(o => { const s = getOrderStatus(o); return s === 'AWAITING' || s === 'ORPHANED'; });
                if (awaitingOrders.some(PihAppsSpecimenCollection.isCollectable)) {
                    actions.append(
                        jq("<i>").addClass("fas fa-fw fa-vial lab-action-icon collect-specimen-group-action")
                            .attr({ "data-patient-uuid": patientUuid, "title": "${ ui.message('pihapps.collectSpecimen') }" })
                    );
                }
                if (awaitingOrders.length > 0) {
                    actions.append(
                        jq("<i>").addClass("fas fa-fw fa-ban lab-action-icon mark-not-performed-group-action")
                            .attr({ "data-patient-uuid": patientUuid, "title": "${ ui.message('pihapps.markNotPerformed') }" })
                    );
                }
                if (canValidateResults && patientWithOrders.orders.some(o => getOrderStatus(o) === 'AWAITING_VALIDATION')) {
                    actions.append(validateResultsAction(patientUuid));
                }
                patientGroupActionExtensions.forEach(ext => {
                    // An action can be limited to patients with at least one order in one of the given statuses
                    const visibleForOrderStatuses = ext.extensionParams?.visibleForOrderStatuses ? [].concat(ext.extensionParams.visibleForOrderStatuses) : null;
                    if (visibleForOrderStatuses && !patientWithOrders.orders.some(o => visibleForOrderStatuses.includes(getOrderStatus(o)))) {
                        return;
                    }
                    const iconClass = (ext.extensionParams && ext.extensionParams.iconClass) || 'fas fa-fw fa-cog';
                    actions.append(
                        jq("<i>").addClass(iconClass + " lab-action-icon lab-ext-group-action")
                            .attr({
                                "data-patient-uuid": patientUuid,
                                "data-extension-id": ext.id,
                                "title": ext.label || ext.id
                            })
                    );
                });
                return actions.html();
            };

            const expandPatientRow = function(trElement, patientWithOrders) {
                const patientUuid = patientWithOrders.patient.uuid;
                const subRowClass = "patient-sub-row-" + patientUuid;
                const alreadyExpanded = jq("." + subRowClass).length > 0;
                jq("." + subRowClass).remove();
                if (!alreadyExpanded) {
                    jq(trElement).find(".expand-indicator").removeClass("fa-caret-right").addClass("fa-caret-down");
                    const subRows = [];
                    patientWithOrders.orders.forEach(order => {
                        const subRow = jq("<tr>").addClass("patient-sub-row " + subRowClass);
                        const urgencyIcon = order.urgency === 'STAT' ? '<i class="fas fa-fw fa-exclamation" style="color:red;"></i>' : '';
                        const metaLabel = (key) => '<span class="text-muted">' + key + ': </span>';
                        const metaParts = [
                            metaLabel('${ ui.encodeJavaScript(ui.message("pihapps.orderDate")) }') + dateUtils.formatAsDateWithoutTime(order.dateActivated),
                            order.encounter?.location?.display ? metaLabel('${ ui.encodeJavaScript(ui.message("pihapps.orderLocation")) }') + order.encounter.location.display : null,
                            order.accessionNumber ? metaLabel('${ ui.encodeJavaScript(ui.message("pihapps.labId")) }') + order.accessionNumber : null,
                            metaLabel('${ ui.encodeJavaScript(ui.message("pihapps.orderNumber")) }') + order.orderNumber
                        ].filter(p => !!p);
                        const cellHtml =
                            '<div class="patient-sub-row-details">' +
                            '<span class="psrd-test">' + urgencyIcon + order.concept.displayStringForLab + '</span>' +
                            '<span class="psrd-meta-block">' + metaParts.join(' &nbsp;·&nbsp; ') + '</span>' +
                            '</div>';
                        subRow.append(jq("<td>").attr("colspan", "2").css("padding-left", "2em").html(cellHtml));
                        subRow.append(jq("<td>").html(getOrderFulfillmentStatus(order)));
                        subRow.append(jq("<td>").append(buildOrderActions(order)));
                        subRows.push(subRow);
                    });
                    // Insert all sub-rows after the patient row, maintaining order
                    let insertAfter = jq(trElement);
                    subRows.forEach(subRow => {
                        subRow.insertAfter(insertAfter);
                        insertAfter = subRow;
                    });
                    renderOrderBadges();

                    // Attach click handlers to newly inserted sub-rows
                    patientWithOrders.orders.forEach(order => {
                        const subRowClass2 = "patient-sub-row-" + patientUuid;
                        // Results entry
                        jq("." + subRowClass2 + " .enter-results-action[data-order-uuid='" + order.uuid + "']").on("click", (event) => {
                            event.stopPropagation();
                            setLabPatientHeader(patientWithOrders.patient);
                            initializeLabResultsForm({
                                order: order,
                                pihAppsConfig: pihAppsConfig,
                                onSuccessFunction: () => { closeLabResults(); patientPagingDataTable.updateTable(); },
                                onCancelFunction: () => { closeLabResults(); closeReasonNotPerformed(); }
                            });
                            openLabResults();
                        });
                        // Collect specimen
                        jq("." + subRowClass2 + " .collect-specimen-action[data-order-uuid='" + order.uuid + "']").on("click", (event) => {
                            event.stopPropagation();
                            setLabPatientHeader(patientWithOrders.patient);
                            if (order.fulfillerEncounter) {
                                viewSpecimenEncounter(order.fulfillerEncounter.uuid);
                            } else {
                                collectSpecimen(patientWithOrders.patient, [order], [order.uuid]);
                            }
                        });
                        // Mark not performed (pre-collection)
                        jq("." + subRowClass2 + " .mark-not-performed-action[data-order-uuid='" + order.uuid + "']").on("click", (event) => {
                            event.stopPropagation();
                            setLabPatientHeader(patientWithOrders.patient);
                            if (getOrderStatus(order) === 'NOT_PERFORMED') {
                                viewOrderNotPerformed(order.uuid);
                            } else {
                                markNotPerformed(patientWithOrders.patient, [order]);
                            }
                        });
                    });
                } else {
                    jq(trElement).find(".expand-indicator").removeClass("fa-caret-down").addClass("fa-caret-right");
                }
            };

            const patientTableUpdated = function() {
                loadOrderBadges(patientPagingDataTable.getRowObjects().flatMap(p => p.orders));
                jq("#patients-table tbody tr").each(function() {
                    const patientUuid = jq(this).find("[data-patient-uuid]").first().attr("data-patient-uuid");
                    if (patientUuid) {
                        jq(this).addClass("patient-group-row")
                            .attr("data-patient-uuid", patientUuid)
                            .css("cursor", "pointer");
                    }
                });

                // Collect Specimen at group level
                jq(".collect-specimen-group-action").off("click").on("click", (event) => {
                    event.stopPropagation();
                    const patientUuid = jq(event.currentTarget).data("patientUuid");
                    const patientWithOrders = patientPagingDataTable.getRowObjects().find(p => p.patient.uuid === patientUuid);
                    if (patientWithOrders) {
                        const collectableOrders = patientWithOrders.orders.filter(PihAppsSpecimenCollection.isCollectable);
                        setLabPatientHeader(patientWithOrders.patient);
                        collectSpecimen(patientWithOrders.patient, collectableOrders, collectableOrders.map(o => o.uuid));
                    }
                });

                // Mark Not Performed at group level (pre-collection)
                jq(".mark-not-performed-group-action").off("click").on("click", (event) => {
                    event.stopPropagation();
                    const patientUuid = jq(event.currentTarget).data("patientUuid");
                    const patientWithOrders = patientPagingDataTable.getRowObjects().find(p => p.patient.uuid === patientUuid);
                    if (patientWithOrders) {
                        const awaitingOrders = patientWithOrders.orders.filter(o => { const s = getOrderStatus(o); return s === 'AWAITING' || s === 'ORPHANED'; });
                        setLabPatientHeader(patientWithOrders.patient);
                        markNotPerformed(patientWithOrders.patient, awaitingOrders);
                    }
                });

                // Extension-configured group actions
                jq(".lab-ext-group-action").off("click").on("click", (event) => {
                    event.stopPropagation();
                    const extensionId = jq(event.currentTarget).data("extensionId");
                    const patientUuid = jq(event.currentTarget).data("patientUuid");
                    const patientWithOrders = patientPagingDataTable.getRowObjects().find(p => p.patient.uuid === patientUuid);
                    if (patientWithOrders) {
                        const ext = patientGroupActionExtensions.find(e => e.id === extensionId);
                        if (ext && ext.extensionParams && ext.extensionParams.jsFunction) {
                            const fn = window[ext.extensionParams.jsFunction];
                            if (typeof fn === 'function') {
                                new Promise(resolve => resolve(fn(patientWithOrders, ext.extensionParams)))
                                    .catch(error => console.warn("Error in action " + ext.id, error));
                            }
                        }
                    }
                });

                // Expand/collapse on row click
                jq("#patients-table tbody tr.patient-group-row").off("click").on("click", function(event) {
                    if (jq(event.target).closest("button, a, i.lab-action-icon").length) return;
                    const patientUuid = jq(this).attr("data-patient-uuid");
                    const patientWithOrders = patientPagingDataTable.getRowObjects().find(p => p.patient.uuid === patientUuid);
                    if (patientWithOrders) {
                        expandPatientRow(this, patientWithOrders);
                    }
                });
            };

            orderFulfillmentStatusOptions.forEach((statusOption) => {
                const checkboxId = "orderFulfillmentStatus-option-" + statusOption.status;
                const checkbox = jq("<input>").attr({
                    type: "checkbox",
                    id: checkboxId,
                    value: statusOption.status,
                    "data-display": statusOption.display
                }).addClass("orderFulfillmentStatus-checkbox");
                const optionLabel = jq("<label>").addClass("status-filter-option").attr("for", checkboxId)
                    .append(checkbox).append(" " + statusOption.display);
                jq("#orderFulfillmentStatus-filter-menu").append(optionLabel);
            });
            jq("#orderFulfillmentStatus-filter-menu").appendTo("body");
            jq(".orderFulfillmentStatus-checkbox").on("change", () => {
                updateOrderFulfillmentStatusSummary();
                refreshActiveTable();
            });
            updateOrderFulfillmentStatusSummary();

            // Apply initial status filter: URL param(s) if present, otherwise default to Ordered + Collected (+ Awaiting validation)
            const defaultFulfillmentStatuses = ["AWAITING_FULFILLMENT", "IN_FULFILLMENT", "AWAITING_VALIDATION"];
            const statusesToApply = initialStatuses.length > 0 ? initialStatuses : defaultFulfillmentStatuses;
            jq(".orderFulfillmentStatus-checkbox").prop("checked", function() {
                return statusesToApply.includes(jq(this).val());
            });
            updateOrderFulfillmentStatusSummary();

            pagingDataTable.initialize({
                tableSelector: "#orders-table",
                tableInfoSelector: "#orders-table-info-and-paging",
                endpoint: openmrsContextPath + "/ws/rest/v1/pihapps/labOrder",
                representation: "custom:(id,uuid,display,orderNumber,dateActivated,scheduledDate,dateStopped,autoExpireDate,orderer:(display),fulfillerStatus,labResultValidation,orderType:(id,uuid,display,name),encounter:(id,uuid,display,encounterDatetime,location:(uuid,display)),fulfillerEncounter:(id,uuid,display,encounterDatetime),careSetting:(uuid,name,careSettingType,display),accessionNumber,urgency,action,patient:" + patientRep + ",concept:" + conceptRep + ")",
                parameters: { ...getFilterParameterValues() },
                columnTransformFunctions: [
                    getEmrId, getPatientName, getOrderNumber, getOrderDate, getOrderLocation, getSpecimenDate, getAccessionNumber, getOrderFulfillmentStatus, getLabTest, getActions
                ],
                datatableOptions: {
                    oLanguage: {
                        sInfo: "${ ui.message("uicommons.dataTable.info") }",
                        sZeroRecords: "${ ui.message("uicommons.dataTable.zeroRecords") }",
                        sEmptyTable: "${ ui.message("uicommons.dataTable.emptyTable") }",
                        sInfoEmpty:  "${ ui.message("uicommons.dataTable.infoEmpty") }",
                        sLoadingRecords:  "${ ui.message("uicommons.dataTable.loadingRecords") }",
                        sProcessing:  "${ ui.message("uicommons.dataTable.processing") }",
                    }
                },
                tableUpdateCallback: () => {
                    orderTableUpdated();
                }
            });

            let patientTableInitialized = false;

            pihAppsConfig.labOrderConfig.availableLabTestsByCategory.forEach((labCategory) => {
                const optGroup = jq("<optGroup>").attr("label", labCategory.category.displayStringForLab);
                labCategory.labTests.forEach((labTest) => {
                    const labOpt = jq("<option>").attr("value", labTest.uuid).html(labTest.displayStringForLab);
                    optGroup.append(labOpt);
                });
                jq("#testConcept-filter").append(optGroup);
            });

            if (visitLocationUuid) {
                const locationRep = "custom:(uuid,display,descendantLocations:(uuid,display,tags:(uuid,name)))";
                jq.get(openmrsContextPath + "/ws/rest/v1/location/" + visitLocationUuid + "?v=" + locationRep, function(visitLocation) {
                    jq("#orderLocation-filter").append(jq("<option>").attr("value", visitLocation.uuid).html(visitLocation.display));
                    (visitLocation.descendantLocations || [])
                        .filter(loc => loc.tags && loc.tags.some(t => t.name === "Login Location"))
                        .sort((a, b) => a.display.localeCompare(b.display))
                        .forEach(loc => jq("#orderLocation-filter").append(jq("<option>").attr("value", loc.uuid).html(visitLocation.display + " - " + loc.display)));
                    jq("#orderLocation-filter").val(visitLocationUuid);
                });
            }

            jq("#test-filter-form").find(":input").change(refreshActiveTable);

            jq("#group-by-order-btn").on("click", function() {
                jq(this).blur();
                jq("#group-by-order-btn").addClass("active");
                jq("#group-by-patient-btn").removeClass("active");
                jq("#order-view-container").show();
                jq("#patient-view-container").hide();
                pagingDataTable.setParameters(getFilterParameterValues());
                pagingDataTable.goToFirstPage();
            });

            jq("#group-by-patient-btn").on("click", function() {
                jq(this).blur();
                jq("#group-by-patient-btn").addClass("active");
                jq("#group-by-order-btn").removeClass("active");
                jq("#order-view-container").hide();
                jq("#patient-view-container").show();
                if (!patientTableInitialized) {
                    patientPagingDataTable.initialize({
                        tableSelector: "#patients-table",
                        tableInfoSelector: "#patients-table-info-and-paging",
                        endpoint: openmrsContextPath + "/ws/rest/v1/pihapps/patientsWithOrders",
                        representation: "custom:patient:" + patientRep + ",orders:(" + patientOrderRep + ")",
                        parameters: { ...getFilterParameterValues() },
                        columnTransformFunctions: [
                            getPatientColumn, getPatientOrdersSummary, getAggregateStatusBadge, getPatientGroupActions
                        ],
                        datatableOptions: {
                            oLanguage: {
                                sInfo: "${ ui.message("uicommons.dataTable.info") }",
                                sZeroRecords: "${ ui.message("uicommons.dataTable.zeroRecords") }",
                                sEmptyTable: "${ ui.message("uicommons.dataTable.emptyTable") }",
                                sInfoEmpty:  "${ ui.message("uicommons.dataTable.infoEmpty") }",
                                sLoadingRecords:  "${ ui.message("uicommons.dataTable.loadingRecords") }",
                                sProcessing:  "${ ui.message("uicommons.dataTable.processing") }",
                            }
                        },
                        tableUpdateCallback: () => {
                            patientTableUpdated();
                        }
                    });
                    patientTableInitialized = true;
                } else {
                    patientPagingDataTable.setParameters(getFilterParameterValues());
                    patientPagingDataTable.goToFirstPage();
                }
            });

            // Apply deep-link grouping param
            if (initialGrouping === 'patient') {
                jq("#group-by-patient-btn").trigger("click");
            }

            jq("#specimen-encounter-section button.cancel").click((event) => {
                event.preventDefault();
                closeEncounterEdit();
            });
            jq("#reason-not-performed-section button.cancel").click((event) => {
                event.preventDefault();
                closeReasonNotPerformed();
            });

            const getOrderFromTable = function(orderUuid) {
                return pagingDataTable.getRowObjects().find((o) => o.uuid === orderUuid);
            }

            // Add clear buttons to filters
            jq(".clearable-input-wrapper").find(".icon-remove").on("click", (event) => {
                const icon = jq(event.target);
                icon.siblings(".clearable-input").val("").change();
            })

            // Order status dropdown: open/close toggle, outside-click to close, clear-all
            jq("#orderFulfillmentStatus-filter-toggle").on("click", (event) => {
                event.stopPropagation();
                const menu = jq("#orderFulfillmentStatus-filter-menu");
                if (!menu.hasClass("show")) {
                    positionOrderFulfillmentStatusMenu();
                }
                menu.toggleClass("show");
            });
            jq(document).on("click", (event) => {
                if (!jq(event.target).closest("#orderFulfillmentStatus-filter-menu, #orderFulfillmentStatus-filter-toggle, #orderFulfillmentStatus-filter-label").length) {
                    jq("#orderFulfillmentStatus-filter-menu").removeClass("show");
                }
            });
            jq("#orderFulfillmentStatus-filter-clear").on("click", (event) => {
                event.stopPropagation();
                jq(".orderFulfillmentStatus-checkbox").prop("checked", false);
                updateOrderFulfillmentStatusSummary();
                refreshActiveTable();
            });
        });
    });
</script>

<style>
#edit-specimen-encounter-section { display: none; }
    #edit-reason-not-performed-section { display: none; }
    #record-lab-results-section { display: none; }
    .lab-patient-header > .col-auto + .col-auto {
        padding-left: 0.3em;
    }
    .lab-patient-header > .lab-patient-demographic:empty {
        display: none;
    }
    .lab-patient-header > .lab-patient-demographic::before {
        content: "\\00B7";
        padding-right: 0.3em;
    }
    .select-buttons {
        padding-bottom: 10px;
    }
    .select-buttons button {
        margin-right: 5px; margin-left: 5px;
    }
    #patients-table tbody tr.patient-group-row:hover {
        background-color: #f0f4ff;
        cursor: pointer;
    }
    #patients-table tbody tr.patient-sub-row {
        font-size: 0.9em;
        background-color: #f9f9f9;
    }
    .patient-sub-row-details {
        display: flex;
        align-items: baseline;
    }
    .patient-sub-row-details .psrd-test {
        flex: 0 0 18%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        padding-right: 1rem;
    }
    .patient-sub-row-details .psrd-meta-block {
        flex: 1;
    }
    #orders-table td:last-child,
    #patients-table td:last-child {
        white-space: nowrap;
    }
    .lab-action-icon {
        font-size: 1.1em;
        cursor: pointer;
        padding: 0 4px;
        color: #495057;
    }
    .lab-ext-badge {
        margin-left: 4px;
    }
    .lab-action-icon:hover {
        color: #0056b3;
    }
    .lab-action-icon + .lab-action-icon {
        margin-left: 1.25rem;
    }
    .lab-action-icon.fa-ban {
        color: #adb5bd;
    }
    .lab-action-icon.fa-ban:hover {
        color: #dc3545;
    }
    .orphaned-order-status {
        color: #856404;
        background-color: #fff3cd;
        border: 1px solid #ffc107;
        border-radius: 3px;
        padding: 1px 4px;
        white-space: nowrap;
    }
    .expand-indicator {
        color: #6c757d;
        font-size: 0.9em;
    }
    #grouping-toggle .btn.active {
        background-color: #6c757d;
        color: #fff;
        border-color: #6c757d;
    }
</style>

<div id="view-orders-section">
    <div class="row justify-content-between align-items-center mb-2">
        <div class="col-auto">
            <h3>${ ui.message("pihapps.labOrderList") }</h3>
        </div>
        <div class="col-auto d-flex align-items-center">
            <span class="mr-2 text-muted" style="font-size:.85em;">${ ui.message("pihapps.groupBy") }:</span>
            <div class="btn-group mr-3" id="grouping-toggle" role="group">
                <button type="button" class="btn btn-sm btn-outline-secondary active" id="group-by-order-btn">${ ui.message("pihapps.groupByOrder") }</button>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="group-by-patient-btn">${ ui.message("pihapps.groupByPatient") }</button>
            </div>
            <a class="btn btn-sm btn-secondary" style="color:#fff;" href="${ orderLabsPage }">${ ui.message("pihapps.addLabOrders") }</a>
        </div>
    </div>

    <form method="get" id="test-filter-form">
        <div class="row justify-content-start align-items-end">
            <div class="col">
                ${ ui.includeFragment("pihapps", "field/datetimepicker", [
                        id: "orderedFrom-filter",
                        formFieldName: "orderedFrom",
                        label: "pihapps.orderedFrom",
                        classes: "form-control",
                        endDate: now,
                        useTime: false,
                        clearButton: true
                ])}
            </div>
            <div class="col">
                ${ ui.includeFragment("pihapps", "field/datetimepicker", [
                        id: "orderedTo-filter",
                        formFieldName: "orderedTo",
                        label: "pihapps.orderedTo",
                        classes: "form-control",
                        endDate: now,
                        useTime: false,
                        clearButton: true
                ])}
            </div>
            <div class="col">
                <label for="orderFulfillmentStatus-filter-toggle" id="orderFulfillmentStatus-filter-label">${ ui.message("pihapps.orderStatus") }</label>
                <div class="status-filter-dropdown-wrapper">
                    <button type="button" id="orderFulfillmentStatus-filter-toggle" class="form-control status-filter-dropdown-toggle">
                        <span id="orderFulfillmentStatus-filter-summary"></span>
                    </button>
                    <i class="icon-remove small status-filter-clear" id="orderFulfillmentStatus-filter-clear"></i>
                    <div id="orderFulfillmentStatus-filter-menu" class="status-filter-dropdown-menu"></div>
                </div>
            </div>
            <div class="col">
                <label for="testConcept-filter">${ ui.message("pihapps.labTest") }</label>
                <div class="clearable-input-wrapper">
                    <select id="testConcept-filter" name="testConcept" class="clearable-input">
                        <option value=""></option>
                    </select>
                    <i class="icon-remove small"></i>
                </div>
            </div>
        </div>
        <div class="row justify-content-start align-items-end">
            <div class="col-md-6 col-sm-6">
                <label for="patient-filter-display">${ ui.message("pihapps.patient") }</label>
                ${ ui.includeFragment("pihapps", "field/patient", [ id: "patient-filter", formFieldName: "patient" ]) }
            </div>
            <div class="col">
                <label for="lab-id-filter">${ ui.message("pihapps.labId") }:</label>
                <div class="clearable-input-wrapper">
                    <input id="lab-id-filter" class="clearable-input" type="text" name="labId" value=""/>
                    <i class="icon-remove small"></i>
                </div>
            </div>
            <div class="col">
                <label for="orderLocation-filter">${ ui.message("pihapps.orderLocation") }</label>
                <select id="orderLocation-filter" name="orderLocation" class="form-control"></select>
            </div>
        </div>
    </form>
    <div id="order-view-container">
    <table id="orders-table">
        <thead>
            <tr>
                <th>${ ui.message("pihapps.emrId") }</th>
                <th>${ ui.message("pihapps.name") }</th>
                <th>${ ui.message("pihapps.orderNumber") }</th>
                <th>${ ui.message("pihapps.orderDate") }</th>
                <th>${ ui.message("pihapps.orderLocation") }</th>
                <th>${ ui.message("pihapps.specimenDate") }</th>
                <th>${ ui.message("pihapps.labId") }</th>
                <th>${ ui.message("pihapps.orderFulfillmentStatus") }</th>
                <th>${ ui.message("pihapps.labTest") }</th>
                <th>${ ui.message("pihapps.actions") }</th>
            </tr>
        </thead>
        <tbody></tbody>
    </table>
    <div id="orders-table-info-and-paging" style="font-size: .9em">
        <div class="row justify-content-between info-and-paging-row">
            <div class="col paging-info"></div>
            <div class="col text-right">
                <a class="first paging-navigation">${ ui.message("uicommons.dataTable.first") }</a>
                <a class="previous paging-navigation">${ ui.message("uicommons.dataTable.previous") }</a>
                <a class="next paging-navigation">${ ui.message("uicommons.dataTable.next") }</a>
                <a class="last paging-navigation">${ ui.message("uicommons.dataTable.last") }</a>
            </div>
        </div>
        <div class="row justify-content-between info-and-paging-row">
            <div class="col paging-size">${ ui.message("uicommons.dataTable.lengthMenu") }</div>
        </div>
    </div>
    </div>
    <div id="patient-view-container" style="display:none;">
    <table id="patients-table">
        <thead>
            <tr>
                <th>${ ui.message("pihapps.patient") }</th>
                <th>${ ui.message("pihapps.orders") }</th>
                <th>${ ui.message("pihapps.orderFulfillmentStatus") }</th>
                <th>${ ui.message("pihapps.actions") }</th>
            </tr>
        </thead>
        <tbody></tbody>
    </table>
    <div id="patients-table-info-and-paging" style="font-size: .9em">
        <div class="row justify-content-between info-and-paging-row">
            <div class="col paging-info"></div>
            <div class="col text-right">
                <a class="first paging-navigation">${ ui.message("uicommons.dataTable.first") }</a>
                <a class="previous paging-navigation">${ ui.message("uicommons.dataTable.previous") }</a>
                <a class="next paging-navigation">${ ui.message("uicommons.dataTable.next") }</a>
                <a class="last paging-navigation">${ ui.message("uicommons.dataTable.last") }</a>
            </div>
        </div>
        <div class="row justify-content-between info-and-paging-row">
            <div class="col paging-size">${ ui.message("uicommons.dataTable.lengthMenu") }</div>
        </div>
    </div>
    </div>
</div>

<div id="edit-specimen-encounter-section">
    <h3 class="lab-patient-header row no-gutters">
        <span class="col-auto">${ ui.message("pihapps.specimenCollectionDetails") } -</span>
        <span class="col-auto"><span class="lab-patient-name"></span> (<span class="lab-emr-id"></span>)</span>
        <span class="col-auto lab-patient-demographic lab-patient-gender"></span>
        <span class="col-auto lab-patient-demographic lab-patient-age"></span>
        <span class="col-auto lab-patient-demographic lab-patient-birthdate"></span>
    </h3>
    ${ ui.includeFragment("pihapps", "labs/specimenCollectionEncounter", ["id": "specimen-encounter-section"])}
</div>

<div id="edit-reason-not-performed-section">
    <h3 class="lab-patient-header row no-gutters">
        <span class="col-auto">${ ui.message("pihapps.removeSelectedOrders") } -</span>
        <span class="col-auto"><span class="lab-patient-name"></span> (<span class="lab-emr-id"></span>)</span>
        <span class="col-auto lab-patient-demographic lab-patient-gender"></span>
        <span class="col-auto lab-patient-demographic lab-patient-age"></span>
        <span class="col-auto lab-patient-demographic lab-patient-birthdate"></span>
    </h3>
    ${ ui.includeFragment("pihapps", "labs/recordOrderNotFulfilled", ["id": "reason-not-performed-section"])}
</div>

<div id="record-lab-results-section">
    <h3 class="lab-patient-header row no-gutters">
        <span class="col-auto">${ ui.message("pihapps.recordLabResults") } -</span>
        <span class="col-auto"><span class="lab-patient-name"></span> (<span class="lab-emr-id"></span>)</span>
        <span class="col-auto lab-patient-demographic lab-patient-gender"></span>
        <span class="col-auto lab-patient-demographic lab-patient-age"></span>
        <span class="col-auto lab-patient-demographic lab-patient-birthdate"></span>
    </h3>
    ${ ui.includeFragment("pihapps", "labs/recordLabResults", ["id": "lab-results-section"])}
</div>