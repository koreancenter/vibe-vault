import React from 'react';
import { AssetAccount, SupportedCurrency } from '../../types';
import { TrackedCreditCard, VaultAssetCategoryMeta } from './VaultAccountList';
import { QuickBalanceModal } from './modals/QuickBalanceModal';
import { AssetScreenshotScanModal } from './modals/AssetScreenshotScanModal';
import { AddAccountModal } from './modals/AddAccountModal';
import { DeleteAccountModal } from './modals/DeleteAccountModal';
import { CreditCardReconcileModal } from './modals/CreditCardReconcileModal';

export {
  QuickBalanceModal,
  AssetScreenshotScanModal,
  AddAccountModal,
  DeleteAccountModal,
  CreditCardReconcileModal,
};

export interface VaultActionModalsProps {
  isLight: boolean;
  currentCurrency: SupportedCurrency;
  accounts: AssetAccount[];
  assetCategories: VaultAssetCategoryMeta[];
  showToast: (message: string, type?: 'success' | 'error') => void;
  // Quick Balance Edit Modal
  editingBalanceAccount: AssetAccount | null;
  onCloseEditBalance: () => void;
  onSaveQuickBalance: (account: AssetAccount, newBalance: number) => Promise<void>;
  // Screenshot Scan Modal
  showScanModal: boolean;
  onCloseScanModal: () => void;
  onSaveScannedAsset: (account: AssetAccount, isNew: boolean) => Promise<void>;
  // Add Account Modal
  showAddModal: boolean;
  onCloseAddModal: () => void;
  onCreateAccount: (account: AssetAccount) => Promise<void>;
  // Delete Confirmation Modal
  deletingAccount: { id: string; name: string } | null;
  onCloseDeleteModal: () => void;
  onConfirmDeleteAccount: () => Promise<void>;
  // Credit Card Reconciliation Modal
  reconcilingCard: TrackedCreditCard | null;
  onCloseReconcileModal: () => void;
  onApplyReconciliation: (card: TrackedCreditCard, targetAmount: number) => Promise<void>;
}

export const VaultActionModals: React.FC<VaultActionModalsProps> = React.memo(({
  currentCurrency,
  accounts,
  assetCategories,
  showToast,
  editingBalanceAccount,
  onCloseEditBalance,
  onSaveQuickBalance,
  showScanModal,
  onCloseScanModal,
  onSaveScannedAsset,
  showAddModal,
  onCloseAddModal,
  onCreateAccount,
  deletingAccount,
  onCloseDeleteModal,
  onConfirmDeleteAccount,
  reconcilingCard,
  onCloseReconcileModal,
  onApplyReconciliation,
}) => {
  return (
    <>
      <QuickBalanceModal
        account={editingBalanceAccount}
        currentCurrency={currentCurrency}
        onClose={onCloseEditBalance}
        onSave={onSaveQuickBalance}
        showToast={showToast}
      />

      <AssetScreenshotScanModal
        isOpen={showScanModal}
        onClose={onCloseScanModal}
        accounts={accounts}
        currentCurrency={currentCurrency}
        onSaveScannedAsset={onSaveScannedAsset}
        showToast={showToast}
      />

      <AddAccountModal
        isOpen={showAddModal}
        onClose={onCloseAddModal}
        currentCurrency={currentCurrency}
        assetCategories={assetCategories}
        onCreateAccount={onCreateAccount}
        showToast={showToast}
      />

      <DeleteAccountModal
        deletingAccount={deletingAccount}
        onClose={onCloseDeleteModal}
        onConfirm={onConfirmDeleteAccount}
      />

      <CreditCardReconcileModal
        card={reconcilingCard}
        currentCurrency={currentCurrency}
        onClose={onCloseReconcileModal}
        onApply={onApplyReconciliation}
        showToast={showToast}
      />
    </>
  );
});

VaultActionModals.displayName = 'VaultActionModals';
