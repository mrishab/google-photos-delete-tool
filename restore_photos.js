(function () {
    'use strict';

    const maxImageCount = "ALL_PHOTOS";
    const autoZoom = 0.25;

    const TIME_CONFIG = {
        restore_cycle: 10000,
        press_button_delay: 2000
    };

    const MAX_CHECKBOX_RETRIES = 10;
    const CHECKBOX_RETRY_DELAY = 1000;
    const MAX_DIALOGS = 3;

    const SELECTORS = {
        toolbarContainer: 'header, [role="toolbar"], div[aria-label*="Selected" i], div[aria-label*="seleccionad" i]',
        restoreButton: 'button[aria-label*="Restore" i], button[data-tooltip*="Restore" i], button[aria-label*="Restaurar" i], button[aria-label*="Restaurer" i], button[aria-label*="Wiederherstellen" i], button[aria-label*="Ripristina" i], button[aria-label*="Восстановить" i], button[aria-label*="복원" i], button[aria-label*="復元" i], button[aria-label*="恢复" i]'
    };

    const RESTORE_TEXTS = [
        'restore', 'restaurar', 'restaurer', 'wiederherstellen', 'ripristina',
        'восстановить', '복원', '復元', '恢复', 'ok', 'continue'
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
        stateKey: '__googlePhotosRestoreState',
        stopFnName: 'stopGooglePhotosRestore',
        taskLabel: 'Google Photos Restore Tool',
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

    function clickRestoreButton() {
        try {
            const btns = document.querySelectorAll(SELECTORS.restoreButton);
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
                    if (isVisible(btn) && labelMatches(btn, RESTORE_TEXTS)) {
                        btn.click();
                        return true;
                    }
                }
            }
        }

        console.warn('[WARN] Restore button not found in toolbar. Retrying in next cycle...');
        return false;
    }

    const restoreCycle = createPhotoBatchRunner({
        runtime,
        maxImageCount,
        pressButtonDelay: TIME_CONFIG.press_button_delay,
        maxCheckboxRetries: MAX_CHECKBOX_RETRIES,
        checkboxRetryDelay: CHECKBOX_RETRY_DELAY,
        maxDialogs: MAX_DIALOGS,
        firstDialogTimeoutExtra: 2000,
        requireFirstDialog: false,
        failIfDialogRemains: false,
        confirmTexts: RESTORE_TEXTS,
        progressKeywords: ['restoring', 'restaurando', 'restauration', 'wiederherstellung'],
        clickActionButton: clickRestoreButton,
        labels: {
            noDialogWarn: '[WARN] Confirmation dialog did not appear.',
            noConfirmBtnWarn: '[WARN] Modal detected but could not locate a matching confirmation button (fail-closed).',
            confirmedDialog: (num, label) => `[INFO] Confirmed restore dialog ${num}: "${label}"`,
            dialogStillOpenWarn: '[WARN] A dialog is still open after handling confirmations.',
            noMorePhotos: '[INFO] No more photos found in Trash.',
            completed: (count) => `[SUCCESS] Restore completed! Total restored: ${count} photos. Tool exited.`,
            targetAlreadyReached: (max) => `[SUCCESS] Target of ${max} photos already restored. Tool exited.`,
            batchDone: (count, target) => `[INFO] Restored batch. Total so far: ${count} / ${target}`,
            targetReached: (max) => `[SUCCESS] Target of ${max} photos restored as requested. Tool exited.`,
            cycleError: '[ERROR] Unexpected error in restore cycle:'
        }
    });

    if (!window.location.href.includes('/trash')) {
        console.warn('[TIP] Make sure you are on https://photos.google.com/trash before running this restore tool.');
    }

    console.log('==================================================');
    console.log('  Google Photos Restore Tool');
    console.log('  Target: ' + (maxImageCount === "ALL_PHOTOS" ? "All photos in trash" : maxImageCount + " photos"));
    console.log('  Cycle delay: ' + TIME_CONFIG.restore_cycle + 'ms');
    console.log('  To stop anytime, type: stopGooglePhotosRestore()');
    console.log('==================================================');

    async function runRestoreLoop() {
        while (state.isRunning) {
            await restoreCycle();
            if (!state.isRunning) break;
            await wait(TIME_CONFIG.restore_cycle);
        }
    }

    runRestoreLoop();
})();
