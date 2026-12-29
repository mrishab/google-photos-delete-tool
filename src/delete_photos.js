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

    /* @include common.js */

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
