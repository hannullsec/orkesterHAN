const { contextBridge, ipcRenderer } = require("electron");

const dinle = (kanal) => (cb) => {
	const f = (_e, veri) => cb(veri);
	ipcRenderer.on(kanal, f);
	return () => ipcRenderer.off(kanal, f);
};

contextBridge.exposeInMainWorld("maskot", {
	ilk: () => ipcRenderer.invoke("maskot:ilk"),
	onDurum: dinle("maskot:durum"),
	onSes: dinle("maskot:ses"),
	onKisayol: dinle("maskot:kisayol"),
	genislet: (deger) => ipcRenderer.send("maskot:genislet", deger),
	yaziyaCevir: (wav) => ipcRenderer.invoke("maskot:yaziyaCevir", wav),
	kopyala: (metin) => ipcRenderer.invoke("maskot:kopyala", metin),
	gonder: (metin) => ipcRenderer.invoke("maskot:gonder", metin),
});
