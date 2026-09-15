const { app, BrowserWindow, ipcMain, session, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');

let mainWindow;

function applyCsp() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self' 'unsafe-inline' 'unsafe-eval' https: data: blob:; connect-src 'self' https: wss:;"
        ],
      },
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#f7f1e6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  applyCsp();
  mainWindow.loadFile('renderer/index.html');

  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 3000);
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// ── 자동 업데이트 ──
// 업데이트가 조용히 실패해 무한 재시작처럼 보이는 일을 막기 위해 상태를 기록한다.
let updateDownloaded = false;   // 새 버전을 내려받아 설치를 시도한 적이 있는가
let manualCheck = false;        // 사용자가 '업데이트 확인'을 직접 눌렀는가

function showUpdateFailed(detail) {
  dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: '업데이트 설치 실패',
    message: '새 버전을 설치하지 못했습니다.',
    detail: `${detail}\n\n지금 쓰는 버전: v${app.getVersion()}\n이 화면을 선생님께 알려 주세요. 앱은 그대로 사용할 수 있습니다.`,
    buttons: ['확인'],
  });
}
autoUpdater.on('update-available', (info) => {
  manualCheck = false;
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: '업데이트 알림',
    message: `새 버전(v${info.version})이 있습니다.`,
    detail: '백그라운드에서 다운로드를 시작합니다. 완료되면 알려드리겠습니다.',
    buttons: ['확인'],
  });
});

autoUpdater.on('update-downloaded', () => {
  updateDownloaded = true;
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: '업데이트 준비 완료',
    message: '새 버전 다운로드가 완료되었습니다.',
    detail: '지금 재시작하면 업데이트가 적용됩니다.',
    buttons: ['지금 재시작', '나중에'],
    defaultId: 0,
  }).then(({ response }) => {
    if (response !== 0) return;
    try {
      autoUpdater.quitAndInstall();
    } catch (e) {
      showUpdateFailed(`설치를 시작하지 못했습니다. (${e.message})`);
      return;
    }
    // 설치가 정상이면 앱이 곧 종료된다. 그대로 살아 있으면 설치가 막힌 것이다.
    setTimeout(() => {
      showUpdateFailed('앱이 설치 폴더를 바꿀 권한이 없어 설치가 막혔을 수 있습니다. 앱을 지우고 설치 페이지에서 다시 설치하면 해결되는 경우가 많습니다.');
    }, 8000);
  });
});

autoUpdater.on('error', (err) => {
  const msg = err?.message || String(err);
  console.log('AutoUpdater error:', msg);
  if (updateDownloaded) {
    // 내려받기까지 끝난 뒤의 오류 = 설치 단계 실패
    showUpdateFailed(`설치 중 오류가 생겼습니다.\n(${msg})`);
    updateDownloaded = false;
    return;
  }
  if (manualCheck) {
    manualCheck = false;
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '업데이트 확인',
      message: '업데이트를 확인할 수 없습니다.',
      detail: `인터넷 연결을 확인해 주세요.\n(${msg})`,
      buttons: ['확인'],
    });
  }
  // 그 밖의 경우(인터넷이 잠깐 끊긴 자동 확인 등)는 조용히 넘어간다.
});

autoUpdater.on('update-not-available', () => {
  console.log('최신 버전 사용 중');
  if (manualCheck) {
    manualCheck = false;
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '업데이트 확인',
      message: '최신 버전을 사용 중입니다.',
      detail: `지금 쓰는 버전: v${app.getVersion()}`,
      buttons: ['확인'],
    });
  }
});

autoUpdater.on('download-progress', (progress) => {
  mainWindow.setProgressBar(progress.percent / 100);
});

// ── IPC ──
ipcMain.on('go-app', () => {
  // 캐시된 이전 프로필 상태(bfcache)가 재사용되지 않도록 매번 새 쿼리로 로드
  mainWindow.loadFile('renderer/app.html', { search: `t=${Date.now()}` });
});

ipcMain.on('logout', () => {
  mainWindow.setProgressBar(-1);
  mainWindow.loadFile('renderer/index.html');
});

ipcMain.handle('get-version', () => app.getVersion());

ipcMain.on('check-update', () => {
  manualCheck = true;
  autoUpdater.checkForUpdates().catch(() => {
    manualCheck = false;
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: '업데이트 확인',
      message: '업데이트를 확인할 수 없습니다.',
      detail: '인터넷 연결을 확인해주세요.',
      buttons: ['확인'],
    });
  });
});
