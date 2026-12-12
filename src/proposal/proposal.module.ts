import { Module } from '@nestjs/common';

import { ProposalFollowupService } from './proposal-followup.service';
import { ProposalController } from './proposal.controller';
import { ProposalService } from './proposal.service';

@Module({
  controllers: [ProposalController],
  providers: [ProposalService, ProposalFollowupService],
  exports: [ProposalService],
})
export class ProposalModule {}
