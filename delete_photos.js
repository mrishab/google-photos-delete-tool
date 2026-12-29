(function () {
    'use strict';

    const maxImageCount = "ALL_PHOTOS";
    const autoZoom = 0.25;

    const TIME_CONFIG = {
        delete_cycle: 10000,
        press_button_delay: 2000
    };

    const MAX_CHECKBOX_RETRIES = 10;
    const CHECKBOX_RETRY_DELAY = 1000;
    const MAX_DIALOGS = 3;

    const SELECTORS = {
        toolbarContainer: 'header, [role="toolbar"], div[data-delete-origin], div[aria-label*="Selected" i], div[aria-label*="seleccionad" i], div[aria-label*="sélectionné" i], div[aria-label*="ausgewählt" i]',
        languageAgnosticDeleteButton: 'div[data-delete-origin] button',
        deleteButton: 'button[aria-label="Delete"], button[data-tooltip*="Delete" i], button[aria-label*="Trash" i], button[aria-label*="Move to trash" i], button[aria-label*="Move to bin" i], button[aria-label*="papelera" i], button[aria-label*="corbeille" i], button[aria-label*="löschen" i], button[aria-label*="cestino" i], button[aria-label*="lixeira" i], button[aria-label*="удалить" i], button[aria-label*="휴지통" i], button[aria-label*="ゴミ箱" i], button[aria-label*="回收站" i]'
    };

    const CONFIRM_TEXTS = [
        'move to trash', 'move to bin', 'delete', 'ok', 'got it', 'entendido', 'continue', 'trash', 'bin', 'remove',
        'mover a la papelera', 'eliminar', 'supprimer', 'placer dans la corbeille', 'löschen',
        'in den papierkorb verschieben', 'sposta nel cestino', 'elimina', 'mover para a lixeira',
        'excluir', 'verwijderen', 'удалить', 'в корзину', '삭제', '휴지통', '削除', 'ゴミ箱',
        '移至回收站', '移到废纸篓'
    ];

    const COMMON_SELECTORS = {
        checkboxPrimary: '[role="checkbox"]',
        checkboxFallback: '.ckGgle',
        dialog: '[aria-modal="true"], [role="alertdialog"], [role="dialog"]',
        dialogDefaultButton: 'button[data-mdc-dialog-button-default], [data-mdc-dialog-button-default], [data-mdc-dialog-action="accept"], [data-mdc-dialog-action="ok"]'
    };

    const COMMON_CANCEL_TEXTS = [
        'cancel', 'close', 'learn more', 'dismiss', 'back', 'keep', 'undo', 'no thanks',
        'cancelar', 'annuler', 'abbrechen', 'annulla', 'отмена', '취소', 'キャンセル', '取消'
    ];

    function createRuntime({ stateKey, stopFnName, taskLabel, manageZoom = false, initialCounts = {} }) {
        const prev = window[stateKey];
        if (prev && typeof prev.stop === 'function') {
            prev.stop({ silentIfStopped: true, reason: `Stopped previously active ${taskLabel} task.` });
        } else if (prev && prev.isRunning) {
            prev.isRunning = false;
        }

        const activeTimers = new Set();
        const activeCleanups = new Set();

        const state = Object.assign({
            isRunning: true,
            cycleInProgress: false,
            originalZoom: manageZoom ? (document.body.style.zoom || '') : undefined
        }, initialCounts);

        function restoreZoom() {
            if (manageZoom && state.originalZoom !== undefined) {
                try { document.body.style.zoom = state.originalZoom; } catch (e) {}
            }
        }

        function cleanupAll() {
            for (const entry of [...activeTimers]) {
                clearTimeout(entry.id);
                activeTimers.delete(entry);
                try { entry.resolve(); } catch (e) {}
            }
            for (const fn of [...activeCleanups]) {
                activeCleanups.delete(fn);
                try { fn(); } catch (e) {}
            }
            restoreZoom();
        }

        state.stop = function ({ silentIfStopped = false, reason } = {}) {
            if (state.isRunning) {
                state.isRunning = false;
                cleanupAll();
                console.log(reason ? `[INFO] ${reason}` : `[INFO] ${taskLabel} stopped by user.`);
            } else if (!silentIfStopped) {
                console.log(`[INFO] No active ${taskLabel} task is currently running.`);
            }
        };

        state.finish = function () {
            state.isRunning = false;
            cleanupAll();
        };

        window[stateKey] = state;
        window[stopFnName] = () => state.stop();

        const wait = (ms) => new Promise((resolve) => {
            if (!state.isRunning) return resolve();
            const entry = { id: null, resolve };
            entry.id = setTimeout(() => {
                activeTimers.delete(entry);
                resolve();
            }, ms);
            activeTimers.add(entry);
        });

        const registerCleanup = (fn) => {
            activeCleanups.add(fn);
            return () => activeCleanups.delete(fn);
        };

        return { state, wait, registerCleanup, restoreZoom };
    }

    const isVisible = (element) => {
        if (!element) return false;
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
        }
        return element.getClientRects().length > 0;
    };

    const labelOf = (element) =>
        (element.getAttribute('aria-label') ||
         element.getAttribute('data-tooltip') ||
         element.getAttribute('title') ||
         element.innerText ||
         element.textContent || '').replace(/\s+/g, ' ').trim();

    const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const textMatchesLabel = (label, text) => {
        const needle = text.toLowerCase();
        if (!label || !needle) return false;
        if (label === needle) return true;
        if (/^[\p{Script=Latin}\p{Script=Cyrillic}\s]+$/u.test(needle)) {
            try {
                const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(needle)}(?![\\p{L}\\p{N}])`, 'u');
                return pattern.test(label);
            } catch (e) {
                return label.includes(needle);
            }
        }
        return label.includes(needle);
    };

    const labelMatches = (element, texts) => {
        const label = labelOf(element).toLowerCase();
        return texts.some((text) => textMatchesLabel(label, text));
    };

    const findCheckboxes = () => {
        const excluded = 'nav, aside, [role="navigation"], [role="dialog"], [role="alertdialog"]';
        const primary = [...document.querySelectorAll(COMMON_SELECTORS.checkboxPrimary)]
            .filter((el) => isVisible(el) && !el.closest(excluded));
        if (primary.length > 0) return primary;
        return [...document.querySelectorAll(COMMON_SELECTORS.checkboxFallback)].filter(isVisible);
    };

    const findVisibleDialog = (dialogSelector = COMMON_SELECTORS.dialog) =>
        [...document.querySelectorAll(dialogSelector)].find(isVisible) || null;

    function observeDomCondition(runtime, checkFn, timeout, onTimeout = checkFn) {
        return new Promise((resolve) => {
            let settled = false;
            let observer = null;
            let timerId = null;
            let unregisterCleanup = null;

            const finish = (result) => {
                if (settled) return;
                settled = true;
                if (observer) {
                    observer.disconnect();
                    observer = null;
                }
                if (timerId !== null) {
                    clearTimeout(timerId);
                    timerId = null;
                }
                if (unregisterCleanup) {
                    unregisterCleanup();
                    unregisterCleanup = null;
                }
                resolve(result);
            };

            unregisterCleanup = runtime.registerCleanup(() => finish(null));

            observer = new MutationObserver(() => {
                if (!runtime.state.isRunning) {
                    finish(null);
                    return;
                }
                const value = checkFn();
                if (value) {
                    finish(value);
                }
            });

            const target = document.body || document.documentElement;
            if (target) {
                observer.observe(target, { childList: true, subtree: true, attributes: true });
            }

            timerId = setTimeout(() => {
                finish(runtime.state.isRunning ? onTimeout() : null);
            }, timeout);
        });
    }

    function waitForDialog(runtime, timeout, dialogSelector = COMMON_SELECTORS.dialog) {
        if (!runtime.state.isRunning) return Promise.resolve(null);

        const existing = findVisibleDialog(dialogSelector);
        if (existing) return Promise.resolve(existing);

        const check = () => findVisibleDialog(dialogSelector);
        return observeDomCondition(runtime, check, timeout, check);
    }

    function waitForDialogClose(runtime, dialog, timeout = 5000) {
        if (!runtime.state.isRunning || !dialog || !document.contains(dialog) || !isVisible(dialog)) {
            return Promise.resolve();
        }

        const isClosed = () => !document.contains(dialog) || !isVisible(dialog);
        return observeDomCondition(runtime, isClosed, timeout, () => true).then(() => undefined);
    }

    function createPhotoBatchRunner(config) {
        const {
            runtime,
            maxImageCount,
            pressButtonDelay,
            maxCheckboxRetries,
            checkboxRetryDelay,
            maxDialogs,
            firstDialogTimeoutExtra,
            requireFirstDialog,
            failIfDialogRemains,
            confirmTexts,
            progressKeywords,
            clickActionButton,
            labels
        } = config;
        const { state, wait, restoreZoom } = runtime;

        async function waitForProgress(timeout = 10000) {
            await wait(600);
            const deadline = Date.now() + timeout;
            while (Date.now() < deadline && state.isRunning) {
                const notifications = [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live="polite"], [aria-live="assertive"]')];
                const busy = notifications.some((el) => {
                    if (!isVisible(el)) return false;
                    const text = (el.innerText || el.textContent || '').toLowerCase();
                    return progressKeywords.some((kw) => text.includes(kw));
                });
                if (!busy) break;
                await wait(500);
            }
        }

        async function confirmAction() {
            for (let index = 0; index < maxDialogs; index++) {
                if (!state.isRunning) return false;

                const timeout = index === 0 ? pressButtonDelay + firstDialogTimeoutExtra : Math.min(pressButtonDelay, 1000);
                const dialog = await waitForDialog(runtime, timeout);

                if (!state.isRunning) return false;

                if (!dialog) {
                    if (index === 0 && requireFirstDialog) {
                        console.warn(labels.noDialogWarn);
                        return false;
                    }
                    return true;
                }

                const confirmButton = findConfirmButton(dialog, confirmTexts);
                if (!confirmButton) {
                    console.warn(labels.noConfirmBtnWarn);
                    return false;
                }

                const buttonLabel = labelOf(confirmButton);
                confirmButton.click();
                console.log(labels.confirmedDialog(index + 1, buttonLabel));

                await waitForDialogClose(runtime, dialog, 5000);
            }

            if (!state.isRunning) return false;

            if (failIfDialogRemains && findVisibleDialog()) {
                console.warn(labels.dialogStillOpenWarn);
                return false;
            }

            await waitForProgress();
            return true;
        }

        return async function runBatchCycle() {
            if (!state.isRunning || state.cycleInProgress) return;
            state.cycleInProgress = true;

            try {
                let attemptCount = 0;
                let checkboxes = [];

                while (attemptCount < maxCheckboxRetries && state.isRunning) {
                    checkboxes = findCheckboxes();
                    if (checkboxes.length > 0) break;

                    window.scrollBy(0, 300);
                    await wait(checkboxRetryDelay);
                    attemptCount++;
                }

                if (!state.isRunning) return;

                if (checkboxes.length === 0) {
                    console.log(labels.noMorePhotos);
                    state.finish();
                    console.log(labels.completed(state.imageCount));
                    return;
                }

                let targetBatchCount = checkboxes.length;
                if (maxImageCount !== "ALL_PHOTOS") {
                    const maxInt = parseInt(maxImageCount, 10);
                    const remaining = Math.max(0, maxInt - state.imageCount);
                    if (remaining <= 0) {
                        state.finish();
                        console.log(labels.targetAlreadyReached(maxImageCount));
                        return;
                    }
                    targetBatchCount = Math.min(checkboxes.length, remaining);
                }

                const targetCheckboxes = checkboxes.slice(0, targetBatchCount);
                const toSelect = targetCheckboxes.filter((cb) => cb.getAttribute('aria-checked') !== 'true');
                toSelect.forEach((cb) => cb.click());
                console.log(`[INFO] Selected ${targetBatchCount} photos (${toSelect.length} newly clicked).`);

                await wait(pressButtonDelay);
                if (!state.isRunning) return;

                if (!clickActionButton()) {
                    return;
                }

                const confirmed = await confirmAction();
                if (!confirmed || !state.isRunning) {
                    return;
                }

                state.imageCount += targetBatchCount;
                const targetDisplay = maxImageCount === "ALL_PHOTOS" ? "All" : maxImageCount;
                console.log(labels.batchDone(state.imageCount, targetDisplay));

                if (maxImageCount !== "ALL_PHOTOS" && state.imageCount >= parseInt(maxImageCount, 10)) {
                    state.finish();
                    console.log(labels.targetReached(maxImageCount));
                    return;
                }
            } catch (err) {
                console.error(labels.cycleError, err);
            } finally {
                state.cycleInProgress = false;
                if (!state.isRunning) {
                    restoreZoom();
                }
            }
        };
    }

    function findConfirmButton(dialog, confirmTexts, cancelTexts = COMMON_CANCEL_TEXTS) {
        const candidates = [...dialog.querySelectorAll('button, [role="button"]')]
            .filter(isVisible)
            .filter((button) => !labelMatches(button, cancelTexts));

        const marked = candidates.find((button) => {
            try { return button.matches(COMMON_SELECTORS.dialogDefaultButton); } catch (e) { return false; }
        });
        if (marked) return marked;

        for (const text of confirmTexts) {
            const exactHit = candidates.find((button) => labelOf(button).toLowerCase() === text.toLowerCase());
            if (exactHit) return exactHit;
        }

        for (const text of confirmTexts) {
            const hit = candidates.find((button) => labelMatches(button, [text]));
            if (hit) return hit;
        }

        return null;
    }

    const runtime = createRuntime({
        stateKey: '__googlePhotosDeleteState',
        stopFnName: 'stopGooglePhotosDelete',
        taskLabel: 'Google Photos Delete Tool',
        manageZoom: true,
        initialCounts: { imageCount: 0 }
    });
    const { state, wait, restoreZoom } = runtime;

    if (autoZoom && typeof autoZoom === 'number') {
        try {
            document.body.style.zoom = String(autoZoom);
            console.log(`[INFO] Auto-zoom set to ${Math.round(autoZoom * 100)}% to fit more photos per batch.`);
        } catch (e) {}
    }

    function clickDeleteButton() {
        try {
            const deleteBtn = document.querySelector(SELECTORS.languageAgnosticDeleteButton);
            if (deleteBtn && isVisible(deleteBtn)) {
                deleteBtn.click();
                return true;
            }
        } catch (e) {}

        try {
            const btns = document.querySelectorAll(SELECTORS.deleteButton);
            for (const btn of btns) {
                if (isVisible(btn) && !btn.closest('nav, aside, [role="navigation"]')) {
                    btn.click();
                    return true;
                }
            }
        } catch (e) {}

        const toolbars = document.querySelectorAll(SELECTORS.toolbarContainer);
        for (const toolbar of toolbars) {
            if (isVisible(toolbar)) {
                const buttons = toolbar.querySelectorAll('button, [role="button"]');
                for (const btn of buttons) {
                    if (isVisible(btn)) {
                        if (labelMatches(btn, CONFIRM_TEXTS) || labelMatches(btn, ['delete', 'trash', 'bin', 'papelera', 'corbeille', 'löschen', 'cestino', 'lixeira', 'verwijderen', 'удалить', '휴지통', 'ゴミ箱', '回收站', '废纸篓'])) {
                            btn.click();
                            return true;
                        }
                    }
                }
            }
        }

        console.warn('[WARN] Delete button not found in toolbar. Retrying in next cycle...');
        return false;
    }

    const deletionCycle = createPhotoBatchRunner({
        runtime,
        maxImageCount,
        pressButtonDelay: TIME_CONFIG.press_button_delay,
        maxCheckboxRetries: MAX_CHECKBOX_RETRIES,
        checkboxRetryDelay: CHECKBOX_RETRY_DELAY,
        maxDialogs: MAX_DIALOGS,
        firstDialogTimeoutExtra: 3000,
        requireFirstDialog: true,
        failIfDialogRemains: true,
        confirmTexts: CONFIRM_TEXTS,
        progressKeywords: [
            'moving', 'deleting', 'déplacement', 'verschoben', 'spostamento',
            'movendo', 'перемещение', '이동 중', '移動中', '正在移动', 'borrando'
        ],
        clickActionButton: clickDeleteButton,
        labels: {
            noDialogWarn: '[WARN] Confirmation dialog did not appear. Retrying in next cycle...',
            noConfirmBtnWarn: '[WARN] Modal detected but could not locate a matching confirmation button (fail-closed). Please click manually if visible.',
            confirmedDialog: (num, label) => `[INFO] Confirmed dialog ${num}: "${label}"`,
            dialogStillOpenWarn: '[WARN] A dialog is still open after handling confirmations. Retrying in next cycle.',
            noMorePhotos: '[INFO] No more photos found.',
            completed: (count) => `[SUCCESS] Deletion completed! Total deleted: ${count} photos. Tool exited.`,
            targetAlreadyReached: (max) => `[SUCCESS] Target of ${max} photos already reached. Tool exited.`,
            batchDone: (count, target) => `[INFO] Deleted batch. Total so far: ${count} / ${target}`,
            targetReached: (max) => `[SUCCESS] Target of ${max} photos deleted as requested. Tool exited.`,
            cycleError: '[ERROR] Unexpected error in deletion cycle:'
        }
    });

    const isEnglish = window.location.search.includes('hl=en') || (document.documentElement && document.documentElement.lang && document.documentElement.lang.startsWith('en'));
    if (!isEnglish) {
        console.warn('[TIP] For best results and maximum selector compatibility, use the English interface: https://photos.google.com/?hl=en');
    }

    console.log('==================================================');
    console.log('  Google Photos Delete Tool');
    console.log('  Target: ' + (maxImageCount === "ALL_PHOTOS" ? "All photos" : maxImageCount + " photos"));
    console.log('  Cycle delay: ' + TIME_CONFIG.delete_cycle + 'ms');
    console.log('  To stop anytime, type: stopGooglePhotosDelete()');
    console.log('==================================================');

    async function runLoop() {
        while (state.isRunning) {
            await deletionCycle();
            if (!state.isRunning) break;
            await wait(TIME_CONFIG.delete_cycle);
        }
    }

    runLoop();
})();
