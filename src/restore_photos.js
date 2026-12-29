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

    /* @include common.js */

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
